const https = require("node:https");
const { isGitHubEnterpriseServer } = require("../github-server.cjs");
const { host } = require("./host.js");
const { isTransientStatus, retry } = require("./retry.js");

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, options, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
    });
    request.on("error", reject);
    request.end();
  });
}

function revocationRequestOptions(token) {
  return {
    method: "DELETE",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "tempoxyz-gh-actions-github-sts",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  };
}

function stsRevocationRequestOptions(token) {
  return {
    method: "DELETE",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "tempoxyz-gh-actions-github-sts",
    },
  };
}

function providerRevocationUrl(env) {
  if (isGitHubEnterpriseServer(env.GITHUB_SERVER_URL)) {
    const server = new URL(env.GITHUB_SERVER_URL);
    if (server.protocol !== "https:" || server.username || server.password) {
      throw new Error("GitHub Enterprise Server URL is invalid.");
    }
    return new URL("/api/v3/installation/token", server).href;
  }
  const apiUrl = env.GITHUB_API_URL || "https://api.github.com";
  return `${apiUrl}/installation/token`;
}

async function revokeToken(token, stsHost, dependencies = {}, env = process.env) {
  const send = dependencies.request || request;
  const withRetry = dependencies.retry || retry;
  const log = dependencies.console || console;
  const stsUrl = (() => {
    try {
      return `https://${host(stsHost)}/sts/exchange`;
    } catch {
      return null;
    }
  })();
  let stsStatus = null;

  if (stsUrl) {
    try {
      stsStatus = await withRetry(
        () => send(stsUrl, stsRevocationRequestOptions(token)),
        { label: "STS token revocation", isTransient: isTransientStatus },
      );
    } catch {
      log.warn("STS token revocation could not reach STS; falling back to GitHub.");
    }
    if (stsStatus === 204) {
      log.log("GitHub App token revoked and STS ledger updated.");
      return;
    }
    if (stsStatus !== null) {
      log.warn(`STS token revocation returned HTTP ${stsStatus}; falling back to GitHub.`);
    }
  } else {
    log.warn("STS host state is unavailable; falling back to GitHub token revocation.");
  }

  const providerUrl = providerRevocationUrl(env);
  const providerStatus = await withRetry(
    () => send(providerUrl, revocationRequestOptions(token)),
    { label: "GitHub token revocation", isTransient: isTransientStatus },
  );
  if (providerStatus !== 204 && providerStatus !== 401) {
    throw new Error(`Failed to revoke GitHub App token (HTTP ${providerStatus}).`);
  }

  // A provider fallback can still reconcile an existing ledger row: GitHub
  // returns 401 for the now-invalid credential, which STS treats as an
  // idempotent revocation success and uses to clear its stored copy.
  if (stsUrl) {
    try {
      if ((await send(stsUrl, stsRevocationRequestOptions(token))) === 204) {
        log.log("GitHub App token revoked and STS ledger updated.");
        return;
      }
    } catch {
      log.warn("STS ledger reconciliation could not reach STS.");
    }
  }

  const outcome = providerStatus === 204 ? "revoked" : "was already invalid or expired";
  log.warn(
    `GitHub App token ${outcome}; its STS ledger row is already clear or reconciliation remains pending.`,
  );
}

function escapeAnnotation(value) {
  return value
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
}

// Revocation is best-effort. The token expires at its requested TTL, so a
// revocation that neither the STS nor GitHub can serve after retries must not
// turn a finished job red; it is reported as a warning instead.
async function main({ env = process.env, dependencies = {} } = {}) {
  const token = env.STATE_token;
  if (!token) {
    console.log("No GitHub App token was minted; skipping revocation.");
    return;
  }

  try {
    await revokeToken(token, env.STATE_sts_host, dependencies, env);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.log(
      "::warning title=GitHub App token revocation failed::" +
        escapeAnnotation(`${reason} The token expires at its requested TTL.`),
    );
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { main, revocationRequestOptions, revokeToken, stsRevocationRequestOptions };
