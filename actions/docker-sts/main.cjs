const { appendFileSync } = require("node:fs");
const { requireCallerOrg } = require("../caller-org.cjs");
const { request } = require("../cloudflare-sts/http.cjs");
const { isTransientStatus, retry, retryAfterMs } = require("../cloudflare-sts/retry.cjs");

const host = "dkr-sts.tempoxyz.org";
const policyPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const leaseIdPattern = new RegExp(`^${uuid}\\.${uuid}$`, "i");
const jwtPattern = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const VALID_TARGETS = new Set(["all", "dockerhub", "registry"]);
// Docker STS marks a refusal retryable only when Docker Hub cannot have
// issued a token, so another exchange cannot leave a second one behind.
const MAX_EXCHANGE_RETRIES = 3;
const MIN_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 60_000;
const EXCHANGE_RETRY_BUDGET_MS = 180_000;

function exchangeUrl(policy, target) {
  const url = new URL(`https://${host}/sts/exchange`);
  url.searchParams.set("identity", policy);
  if (target && target !== "dockerhub") {
    url.searchParams.set("target", target);
  }
  return url;
}

// The STS's error text, when it is a short line of plain text.
function refusalDetail(response) {
  try {
    const message = JSON.parse(response.body)?.error;
    if (typeof message === "string" && /^[A-Za-z0-9 ():,.'_-]{1,200}$/.test(message)) {
      return `: ${message}`;
    }
  } catch {
    // Report only the status for anything else.
  }
  return "";
}

function retryableRefusal(response) {
  if (response.status !== 503) return false;
  try {
    return JSON.parse(response.body)?.retryable === true;
  } catch {
    return false;
  }
}

function parseResponse(response, label) {
  if (response.status !== 200) {
    throw new Error(`${label} failed (HTTP ${response.status})${refusalDetail(response)}`);
  }
  try {
    return JSON.parse(response.body);
  } catch {
    throw new Error(`${label} returned invalid JSON`);
  }
}

async function githubOidc(env, send, log) {
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || "";
  const requestUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  if (!/^\S+$/.test(requestToken) || !requestUrl) {
    throw new Error("The job needs id-token: write to request a GitHub OIDC token");
  }
  let oidcUrl;
  try {
    oidcUrl = new URL(requestUrl);
  } catch {
    throw new Error("GitHub OIDC request URL is invalid");
  }
  if (oidcUrl.protocol !== "https:" || oidcUrl.username || oidcUrl.password) {
    throw new Error("GitHub OIDC request URL is invalid");
  }
  oidcUrl.searchParams.set("audience", host);
  let oidcResponse;
  try {
    oidcResponse = await send(oidcUrl, {
      headers: { authorization: `Bearer ${requestToken}` },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("GitHub OIDC request")) {
      throw error;
    }
    throw new Error(`GitHub OIDC request failed: ${error.message}`, { cause: error });
  }
  const oidc = parseResponse(oidcResponse, "GitHub OIDC request")?.value;
  if (typeof oidc !== "string" || oidc.length > 16 * 1024 || !jwtPattern.test(oidc)) {
    throw new Error("GitHub OIDC response did not contain a valid token");
  }
  log(`::add-mask::${oidc}`);
  return oidc;
}

async function exchangeSingleTarget({
  policy,
  ttl,
  target,
  oidc,
  env,
  send,
  log,
  sleep,
  now,
  random,
}) {
  const url = exchangeUrl(policy, target);
  url.searchParams.set("ttl", ttl);
  // A failed response can follow a successful mint, so repeat the exchange
  // only when the STS says no token was issued. A request error is final.
  const start = now();
  let response;
  for (let retries = 0; ; retries += 1) {
    try {
      response = await send(url, {
        method: "POST",
        headers: { authorization: `Bearer ${oidc}` },
        timeoutMs: 60_000,
      });
    } catch (error) {
      throw new Error(`Docker STS exchange failed: ${error.message}`, { cause: error });
    }
    if (!retryableRefusal(response) || retries >= MAX_EXCHANGE_RETRIES) break;
    // Equal jitter over the backoff, and never sooner than the STS asks. When
    // Retry-After sets the wait, jitter on top of it so jobs refused together
    // don't retry in step.
    const backoff = Math.min(MIN_RETRY_DELAY_MS * 2 ** retries, MAX_RETRY_DELAY_MS);
    const spread = random() * (backoff / 2);
    const requested = Math.min(retryAfterMs(response, now()) ?? 0, MAX_RETRY_DELAY_MS);
    const waitMs = Math.round(Math.max(backoff / 2, requested) + spread);
    if (now() + waitMs - start > EXCHANGE_RETRY_BUDGET_MS) break;
    log(
      `Docker STS exchange refused (HTTP ${response.status})${refusalDetail(response)}; ` +
        `retrying in ${waitMs}ms (retry ${retries + 1}/${MAX_EXCHANGE_RETRIES}).`,
    );
    await sleep(waitMs);
  }
  const lease = parseResponse(response, "Docker STS exchange");
  const token = lease?.token;

  if (target === "registry" && lease?.target === "registry") {
    if (typeof token !== "string" || token.length > 16 * 1024 || !jwtPattern.test(token)) {
      throw new Error("Docker STS response did not contain a valid registry JWT");
    }
    log(`::add-mask::${token}`);
    return { token };
  }

  const leaseId = lease?.lease_id;
  if (leaseId !== undefined) {
    if (typeof leaseId !== "string" || !leaseIdPattern.test(leaseId)) {
      throw new Error("Docker STS response did not contain a valid lease ID");
    }
    log(`::add-mask::${leaseId}`);
    appendFileSync(env.GITHUB_STATE, `identity=${policy}\nlease_id=${leaseId}\n`);
  }
  if (target === "registry") {
    throw new Error("Docker STS did not issue a registry JWT");
  }
  if (typeof token !== "string" || !/^dckr_oat_[A-Za-z0-9_-]{1,1024}$/.test(token)) {
    throw new Error("Docker STS response did not contain a valid Docker Hub token");
  }
  if (leaseId === undefined) {
    log(
      "::warning title=Docker STS cleanup::Docker STS returned no lease ID. The token will expire at its original deadline.",
    );
  }
  log(`::add-mask::${token}`);
  return { token };
}

async function exchange(
  env = process.env,
  send = request,
  log = console.log,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  { now = Date.now, random = Math.random } = {},
) {
  requireCallerOrg("docker-sts", env);
  const policy = env.INPUT_POLICY || "";
  if (!policyPattern.test(policy)) {
    throw new Error(
      "policy must be a Docker STS policy name (lowercase letters, digits, underscores, or hyphens)",
    );
  }

  const ttl = env.INPUT_TTL || "15m";
  const minutes = Number(/^(\d{1,3})m$/.exec(ttl)?.[1]);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60) {
    throw new Error("ttl must be between 5m and 60m");
  }

  const target = (env.INPUT_TARGET || "dockerhub").trim();
  if (!VALID_TARGETS.has(target)) {
    throw new Error("target must be one of: all, dockerhub, registry");
  }

  if (!env.GITHUB_OUTPUT) throw new Error("GITHUB_OUTPUT is unavailable");
  if (target !== "registry" && !env.GITHUB_STATE) throw new Error("GITHUB_STATE is unavailable");

  const oidc = await githubOidc(
    env,
    (oidcUrl, options) =>
      retry((timeoutMs) => send(oidcUrl, { ...options, timeoutMs }), {
        label: "GitHub OIDC request",
        isTransient: (response) => isTransientStatus(response.status),
        now,
        sleep,
        random,
      }),
    log,
  );

  if (target === "dockerhub") {
    const result = await exchangeSingleTarget({
      policy,
      ttl,
      target: "dockerhub",
      oidc,
      env,
      send,
      log,
      sleep,
      now,
      random,
    });
    appendFileSync(env.GITHUB_OUTPUT, `token=${result.token}\n`);
    return;
  }

  if (target === "registry") {
    const result = await exchangeSingleTarget({
      policy,
      ttl,
      target: "registry",
      oidc,
      env,
      send,
      log,
      sleep,
      now,
      random,
    });
    appendFileSync(
      env.GITHUB_OUTPUT,
      `token=\nregistry-token=${result.token}\ndockerhub-available=false\nregistry-available=true\n`,
    );
    return;
  }

  // target === "all": request both Docker Hub and dkr.tempoxyz.org in parallel.
  // Degrade gracefully with a warning annotation if one target is unavailable,
  // and fail only if both targets fail.
  const [hubResult, registryResult] = await Promise.allSettled([
    exchangeSingleTarget({
      policy,
      ttl,
      target: "dockerhub",
      oidc,
      env,
      send,
      log,
      sleep,
      now,
      random,
    }),
    exchangeSingleTarget({
      policy,
      ttl,
      target: "registry",
      oidc,
      env,
      send,
      log,
      sleep,
      now,
      random,
    }),
  ]);

  const hubOk = hubResult.status === "fulfilled";
  const regOk = registryResult.status === "fulfilled";

  if (!hubOk && !regOk) {
    throw new Error(
      `All Docker STS targets failed (dockerhub: ${hubResult.reason?.message || hubResult.reason}; registry: ${registryResult.reason?.message || registryResult.reason})`,
    );
  }
  if (!hubOk) {
    log(
      `::warning title=Docker STS degraded::Docker Hub credential exchange failed (${hubResult.reason?.message || hubResult.reason}); continuing with dkr.tempoxyz.org JWT.`,
    );
  }
  if (!regOk) {
    log(
      `::warning title=Docker STS degraded::dkr.tempoxyz.org JWT exchange failed (${registryResult.reason?.message || registryResult.reason}); continuing with Docker Hub token.`,
    );
  }

  appendFileSync(
    env.GITHUB_OUTPUT,
    `token=${hubOk ? hubResult.value.token : ""}\n` +
      `registry-token=${regOk ? registryResult.value.token : ""}\n` +
      `dockerhub-available=${hubOk ? "true" : "false"}\n` +
      `registry-available=${regOk ? "true" : "false"}\n`,
  );
}

if (require.main === module) {
  exchange().catch((error) => {
    console.error(`::error title=Docker STS::${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { exchange, exchangeUrl, githubOidc, leaseIdPattern, policyPattern };
