const fs = require("node:fs");
const { requireCallerOrg } = require("../caller-org.cjs");
const { validateAccount } = require("./account.cjs");
const { request } = require("./http.cjs");
const { validateHost } = require("./host.cjs");
const { isTransientStatus, retry } = require("./retry.cjs");
const { parseTtl } = require("./ttl.cjs");
const { disabledWarning, isServiceDisabled, requireServiceEnabled } = require("./status.cjs");

function input(name) {
  const key = name.toUpperCase();
  return (
    process.env[`INPUT_${key}`] ||
    process.env[`INPUT_${key.replaceAll("-", "_")}`] ||
    ""
  );
}

function output(name, value) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function state(name, value) {
  fs.appendFileSync(process.env.GITHUB_STATE, `${name}=${value}\n`);
}

const RUNNER_IP_PROOF_HEADER = "x-cloudflare-sts-ip-proof";
const RUNNER_IP_TIMEOUT_MS = 3_000;
const RUNNER_IP_PROOF = /^[0-9a-f]{64}$/;
const IPV4_UNAVAILABLE_CODES = new Set([
  "EADDRNOTAVAIL",
  "EAFNOSUPPORT",
  "EAI_ADDRFAMILY",
  "EAI_FAMILY",
  "EAI_NODATA",
  "EAI_NONAME",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
]);

function isIpv4Unavailable(error) {
  return typeof error?.code === "string" && IPV4_UNAVAILABLE_CODES.has(error.code);
}

function parseJson(body) {
  try {
    return JSON.parse(body);
  } catch {
    return {};
  }
}

// On dual-stack runners, register the runner's IPv6 address before exchanging
// over IPv4 so the issued token accepts both runner address families. Single-
// stack runners and older STS deployments fall back without failing the step.
async function fetchIpv6Proof(host, oidc) {
  const runnerIpUrl = new URL(`https://${host}/sts/runner-ip`);
  try {
    const response = await request(runnerIpUrl, {
      method: "POST",
      family: 6,
      timeoutMs: RUNNER_IP_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${oidc}`,
        "content-length": "0",
      },
    });
    if (response.status < 200 || response.status >= 300) return null;
    const body = parseJson(response.body);
    return typeof body.proof === "string" && RUNNER_IP_PROOF.test(body.proof)
      ? body.proof
      : null;
  } catch {
    return null;
  }
}

async function main() {
  requireCallerOrg("cloudflare-sts");
  const host = validateHost(input("host") || "cf-sts.tempoxyz.net");

  const account = validateAccount(input("account"));

  const policy = input("policy");
  if (
    !/^[A-Za-z0-9._-]{1,64}$/.test(policy) ||
    policy === "." ||
    policy === ".."
  ) {
    throw new Error(
      "policy must contain 1-64 letters, numbers, dots, underscores, or hyphens",
    );
  }
  const ttl = input("ttl") || "15m";
  parseTtl(ttl);

  const oidcRequestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  const oidcRequestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  if (!oidcRequestToken)
    throw new Error("id-token: write permission is required");
  if (!oidcRequestUrl)
    throw new Error("GitHub OIDC request URL is unavailable");

  // A paused STS says so up front. The standalone action has no fallback, so
  // the annotation says why no token was issued before the step fails, instead
  // of retrying against the STS's rejections for the rest of the budget.
  try {
    await requireServiceEnabled(host);
  } catch (error) {
    if (isServiceDisabled(error)) {
      disabledWarning(error, "No Cloudflare API token was issued to this job.");
    }
    throw error;
  }

  const oidcUrl = new URL(oidcRequestUrl);
  oidcUrl.searchParams.set("audience", host);
  const oidcResponse = await retry(
    (timeoutMs) =>
      request(oidcUrl, {
        timeoutMs,
        headers: { Authorization: `Bearer ${oidcRequestToken}` },
      }),
    {
      label: "GitHub OIDC request",
      isTransient: (response) => isTransientStatus(response.status),
    },
  );
  if (oidcResponse.status < 200 || oidcResponse.status >= 300) {
    throw new Error(`GitHub OIDC request failed (HTTP ${oidcResponse.status})`);
  }
  const oidc = parseJson(oidcResponse.body).value;
  if (
    typeof oidc !== "string" ||
    oidc.length === 0 ||
    oidc.length > 16 * 1024 ||
    /[\r\n]/.test(oidc)
  ) {
    throw new Error("GitHub OIDC response did not contain a valid token");
  }

  const ipv6Proof = await fetchIpv6Proof(host, oidc);
  let exchangeFamily = ipv6Proof !== null ? 4 : undefined;

  const exchangeUrl = new URL(`https://${host}/sts/exchange`);
  exchangeUrl.searchParams.set("account", account);
  exchangeUrl.searchParams.set("identity", policy);
  exchangeUrl.searchParams.set("ttl", ttl);
  const exchangeResponse = await retry(
    async (timeoutMs) => {
      const headers = {
        Authorization: `Bearer ${oidc}`,
        ...(ipv6Proof !== null ? { [RUNNER_IP_PROOF_HEADER]: ipv6Proof } : {}),
      };
      try {
        return await request(exchangeUrl, {
          method: "POST",
          ...(exchangeFamily !== undefined ? { family: exchangeFamily } : {}),
          timeoutMs,
          headers,
        });
      } catch (error) {
        // An IPv6-only runner can obtain an IPv6 proof but has no IPv4 route
        // or A-record resolution; fall back to automatic address selection
        // only on those failures so transient errors still exchange over IPv4.
        if (exchangeFamily === 4 && isIpv4Unavailable(error)) {
          exchangeFamily = undefined;
        }
        throw error;
      }
    },
    {
      label: "Cloudflare STS exchange",
      requestTimeoutMs: 60_000,
      isTransient: (response) => isTransientStatus(response.status),
    },
  );

  const exchangeBody = parseJson(exchangeResponse.body);
  if (exchangeResponse.status < 200 || exchangeResponse.status >= 300) {
    const message =
      typeof exchangeBody.message === "string"
        ? `: ${exchangeBody.message.replace(/[\r\n]+/g, " ").slice(0, 500)}`
        : "";
    throw new Error(
      `Cloudflare STS exchange failed (HTTP ${exchangeResponse.status})${message}`,
    );
  }

  const token = exchangeBody.token;
  const tokenId = exchangeBody.token_id;
  const expiresAt = exchangeBody.expires_at;
  const accountId = exchangeBody.account_id;
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > 16 * 1024 ||
    /[\r\n]/.test(token) ||
    typeof tokenId !== "string" ||
    !/^[0-9a-f]{32}$/.test(tokenId) ||
    typeof expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(expiresAt) ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    typeof accountId !== "string" ||
    !/^[0-9a-f]{32}$/.test(accountId)
  ) {
    throw new Error("Cloudflare STS exchange response was invalid");
  }

  console.log(`::add-mask::${token}`);
  state("token_id", tokenId);
  state("account", account);
  state("identity", policy);
  state("host", host);
  output("token", token);
  output("expires-at", expiresAt);
  output("account-id", accountId);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
