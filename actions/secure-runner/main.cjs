const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { append, maskSecret, required } = require("../step-security-sts/main.cjs");
const { endpoint: stepSecurityEndpoint } = require("../step-security-sts/http.cjs");
const { warning } = require("../harden-runner/annotations.cjs");
const hardenRunner = require("../harden-runner/pre.cjs");
const { enforcementDisabled, oidcAvailable } = hardenRunner;
const socketSts = require("../socket-sts/main.cjs");
const { host: socketHost } = require("../socket-sts/http.cjs");
const { disabledMessage, isServiceDisabled } = require("../socket-sts/status.cjs");
const { AUDIENCE: AEGIS_AUDIENCE, downloadAndVerify, retry } = require("./aegis-release.cjs");
const { installAegis } = require("../aegis/install.cjs");
const { runCommand } = require("./command.cjs");
const { prepareConfiguration } = require("../aegis/token-provider.cjs");
const { runnerOIDCEnvironment } = require("../aegis/github-oidc.cjs");
const { identity, retire } = require("../aegis-report/linux-lifecycle.cjs");
const { createOidcClient } = require("./oidc.cjs");
const { callerOrgAllowed, callerOrgMessage } = require("../caller-org.cjs");
const { startHardenRunner } = require("./harden.cjs");
const { exportNodeTrust } = require("./node-trust.cjs");

const TITLE = "Package-policy enforcement disabled";

// Stage descriptions, worded as the Aegis composite's status report words them
// so existing checks on the annotation keep matching.
const STAGES = {
  socket: "the Socket STS did not issue a Socket API token",
  cli: "a GitHub CLI with attestation support could not be bootstrapped",
  download: "the Aegis release could not be downloaded and verified",
  provider: "the Aegis token provider could not be started",
  lifecycle: "the Aegis lifecycle handler could not be prepared",
  install: "the Aegis package could not be installed",
};

class StageError extends Error {
  constructor(reason, cause) {
    super(`${reason}: ${cause.message}`, { cause });
    this.name = "StageError";
    this.reason = reason;
  }
}

async function stage(reason, operation) {
  try {
    return await operation();
  } catch (error) {
    throw new StageError(reason, error instanceof Error ? error : new Error(String(error)));
  }
}

function eventPayload(env) {
  try {
    return JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  } catch {
    return {};
  }
}

// GitHub never issues an OIDC token to pull_request runs from forks, whatever
// permissions the workflow declares. Only that case may run without a firewall.
function forkPullRequest(env) {
  if (env.GITHUB_EVENT_NAME !== "pull_request") return false;
  const head = eventPayload(env).pull_request?.head?.repo?.full_name;
  return typeof head === "string" && head !== "" && head !== env.GITHUB_REPOSITORY;
}

// Runs the checksum-pinned GitHub CLI bootstrap and returns the PATH entries
// it published through GITHUB_PATH. Those only reach later steps on their own;
// this process must add them itself before calling `gh`.
async function ensureGitHubCli({ env, token, execute = runCommand, sleep }) {
  const script = path.join(__dirname, "..", "setup-foundry", "ensure-gh.sh");
  const pathFile = env.GITHUB_PATH;
  const before = pathFile && fs.existsSync(pathFile) ? fs.statSync(pathFile).size : 0;
  await retry(
    () => execute("bash", [script], { env: { ...env, GH_TOKEN: token } }),
    "GitHub CLI bootstrap",
    sleep,
  );
  if (!pathFile || !fs.existsSync(pathFile)) return [];
  return fs.readFileSync(pathFile, "utf8").slice(before).split(/\r?\n/).filter(Boolean);
}

// Returns a provider for one audience that serves the warmed assertion first
// and a fresh one on every later call, which is what both STS clients expect
// after a consumed assertion.
function assertionProvider(oidc, audience) {
  let first = true;
  return () => {
    const fresh = !first;
    first = false;
    return oidc.token(audience, { fresh });
  };
}

async function main({ env = process.env, platform = process.platform, deps = {} } = {}) {
  // Reject invalid hosts before either branch can make requests. Disabled and
  // fork runs retain their existing skip/inline-policy behavior.
  if (!enforcementDisabled(env) && oidcAvailable(env)) {
    stepSecurityEndpoint(env["INPUT_STEP-SECURITY-STS-HOST"] || "ss-sts.tempoxyz.net");
    socketHost(env["INPUT_SOCKET-STS-HOST"] || "socket-sts.tempoxyz.net");
  }
  const hardenRunner = Promise.resolve().then(() => (deps.startHardenRunner || startHardenRunner)({ env }));
  const hardenRunnerSettled = hardenRunner.then(() => {}, () => {});
  const results = await Promise.allSettled([
    hardenRunner,
    Promise.resolve().then(() => setupAegis({ env, platform, deps, hardenRunnerSettled })),
  ]);
  // A fatal failure in either branch must not let the action exit while the
  // other branch is still installing or recording state needed by post cleanup.
  const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, "Secure Runner setup failed");
}

async function setupAegis({ env, platform, deps, hardenRunnerSettled = Promise.resolve() }) {
  const {
    spawn = spawnSync,
    sleep,
    oidc = createOidcClient({ env }),
    exchangeSocket = socketSts.exchange,
    ensureCli = ensureGitHubCli,
    download = downloadAndVerify,
    prepareConfig = prepareConfiguration,
    readIdentity = identity,
    retireIncumbent = retire,
    install = installAegis,
    exportTrust = exportNodeTrust,
  } = deps;

  if (enforcementDisabled(env)) {
    console.log("Runner security enforcement is disabled for this job; Aegis will not be installed.");
    return;
  }
  // Socket STS and Aegis refuse workflows from organizations outside their
  // allowlists, such as forks in other accounts. Skip without asking them.
  for (const service of ["socket-sts", "aegis"]) {
    if (!callerOrgAllowed(service, env)) {
      warning(
        `${callerOrgMessage(service, env)} No package firewall will be installed; ` +
          "downloads will not be inspected or blocked.",
        TITLE,
        env,
      );
      return;
    }
  }
  if (!oidcAvailable(env)) {
    if (forkPullRequest(env)) {
      warning(
        "This job is running for a fork pull request, which receives no GitHub OIDC token. " +
          "No package firewall will be installed; downloads will not be inspected or blocked.",
        TITLE,
        env,
      );
      return;
    }
    throw new Error(
      "ACTIONS_ID_TOKEN_REQUEST_TOKEN is missing: the job must grant id-token: write " +
        `(event: ${env.GITHUB_EVENT_NAME || "unknown"})`,
    );
  }

  const state = required("GITHUB_STATE", env);
  const socketEndpoint = socketHost(env["INPUT_SOCKET-STS-HOST"] || "socket-sts.tempoxyz.net");

  // Socket authentication and the verified release download are independent.
  // Warm both assertions before starting their respective branches.
  oidc.token(socketEndpoint).catch(() => {});
  oidc.token(AEGIS_AUDIENCE).catch(() => {});

  try {
    const results = await Promise.allSettled([
      (async () => {
        const socket = await stage(STAGES.socket, () =>
          exchangeSocket({ endpoint: socketEndpoint, getAssertion: assertionProvider(oidc, socketEndpoint), sleep }));
        maskSecret(socket.token);
        append(state, "socket_token", socket.token);
        append(state, "socket_host", socketEndpoint);
        return socket;
      })(),
      (async () => {
        const pathEntries = await stage(STAGES.cli, () => ensureCli({ env, token: env["INPUT_TOKEN"] || env.GITHUB_TOKEN, sleep }));
        return stage(STAGES.download, () =>
          download({ version: env["INPUT_AEGIS-VERSION"] || "", getOidc: assertionProvider(oidc, AEGIS_AUDIENCE),
            token: env["INPUT_TOKEN"] || env.GITHUB_TOKEN, runnerOS: env.RUNNER_OS, runnerArch: env.RUNNER_ARCH,
            env, pathEntries, sleep }));
      })(),
    ]);
    // Drain both branches even on failure: a late Socket token must be masked
    // and saved for post cleanup. Never configure or install unless both pass.
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
    const [socket, artifact] = results.map((result) => result.value);
    const config = await stage(STAGES.provider, async () => {
      // Reuse the release download's assertion instead of making the first
      // package scan acquire identity under the provider's 1.5-second timeout.
      // If it aged out during installation preparation, the setup OIDC client
      // refreshes it with its existing bounded retries before service startup.
      const initialToken = await oidc.token(AEGIS_AUDIENCE);
      return prepareConfig(socket.token, { env, oidc: { ...runnerOIDCEnvironment(env), initialToken },
        socket: { endpoint: socketEndpoint, expiresAt: socket.expiresAt },
        onProvider: (url) => append(state, "socket_provider_url", url),
      });
    });

    // Register the log upload before installing, so a failed install still
    // uploads what Aegis logged. On Linux, wait for Harden Runner setup to
    // settle before retiring an incumbent installation or installing Aegis:
    // StepSecurity's Linux agent patches /etc/hosts synchronously during
    // startup (before reporting Initialized), which would otherwise modify
    // /etc/hosts after Aegis journals it and cause aegis uninstall to fail.
    await stage(STAGES.lifecycle, async () => {
      append(state, "aegis_action", env.GITHUB_ACTION || "secure-runner");
      if (platform === "linux") {
        await hardenRunnerSettled;
        const owner = await readIdentity(JSON.parse(fs.readFileSync(config, "utf8")));
        await retireIncumbent();
        append(state, "aegis_installation_identity", owner);
      }
    });

    const installed = await stage(STAGES.install, () =>
      install({ platform, packagePath: artifact.package, configPath: config, env, spawn, sleep }));
    exportTrust({ env, platform });
    console.log(`Aegis installed at ${installed.binary}; runtime warning verdicts are reported at job end.`);
  } catch (error) {
    if (!(error instanceof StageError)) throw error;
    // Any failure to set the firewall up leaves the job running without one
    // rather than failing it; the annotation names the stage and the error.
    // An STS an operator paused is reported as disabled, with their reason,
    // rather than as an outage.
    const consequence =
      "No package firewall is running for this job, so package downloads are not inspected or blocked.";
    if (isServiceDisabled(error.cause)) {
      warning(
        disabledMessage(error.cause, `Aegis was not installed: ${error.reason}. ${consequence}`),
        `${error.cause.service} disabled`,
        env,
      );
    } else {
      warning(`Aegis was not installed: ${error.reason} (${error.cause.message}). ${consequence}`, TITLE, env);
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  STAGES,
  StageError,
  assertionProvider,
  ensureGitHubCli,
  forkPullRequest,
  main,
};
