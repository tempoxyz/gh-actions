const { request } = require("../cloudflare-sts/http.cjs");
const { isTransientStatus, retry } = require("../cloudflare-sts/retry.cjs");
const { exchangeUrl, githubOidc, leaseIdPattern, policyPattern } = require("./main.cjs");

async function release(env = process.env, send = request, log = console.log, sleep) {
  const leaseId = env.STATE_lease_id || "";
  if (!leaseId) return;

  const identity = env.STATE_identity || "";
  if (!leaseIdPattern.test(leaseId) || !policyPattern.test(identity)) {
    throw new Error("Stored Docker STS lease is invalid");
  }
  log(`::add-mask::${leaseId}`);

  const sendWithRetry = (label, url, options, body) =>
    retry((timeoutMs) => send(url, { ...options, timeoutMs }, body), {
      label,
      isTransient: (response) => isTransientStatus(response.status),
      maxRetries: 2,
      maxElapsedMs: 30_000,
      rateLimitMaxRetries: 2,
      rateLimitElapsedMs: 30_000,
      sleep,
    });

  const oidc = await githubOidc(
    env,
    (url, options) => sendWithRetry("GitHub OIDC request", url, options),
    log,
  );
  const body = JSON.stringify({ lease_id: leaseId });
  const response = await sendWithRetry(
    "Docker STS lease release",
    exchangeUrl(identity),
    {
      method: "DELETE",
      headers: {
        authorization: `Bearer ${oidc}`,
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      },
    },
    body,
  );
  if (response.status !== 204) {
    throw new Error(`Docker STS lease release failed (HTTP ${response.status})`);
  }
  log("Docker STS lease released.");
}

if (require.main === module) {
  release().catch((error) => {
    console.log(`::warning title=Docker STS cleanup::${error.message}. The token will expire at its original deadline.`);
  });
}

module.exports = { release };
