const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const entrypoints = {
  pre: "dist/pre/index.js",
  main: "dist/index.js",
  post: "dist/post/index.js",
};

function registrationInputs(env) {
  const customer = env.STATE_step_security_customer;
  const serverName = env.STATE_step_security_server_name;
  const hasLeaseRegistration = customer && serverName;
  return {
    INPUT_CUSTOMER: env.INPUT_CUSTOMER?.trim() || (hasLeaseRegistration ? customer : ""),
    "INPUT_SERVER-NAME": env["INPUT_SERVER-NAME"]?.trim() || (hasLeaseRegistration ? serverName : ""),
  };
}

// Builds the environment for a vendored Harden Runner entrypoint. A string
// token enables the StepSecurity policy store with that API key. `null` runs
// Harden Runner without the policy store, so it applies the inline policy from
// the action's own inputs (egress-policy, allowed-endpoints, ...). That is the
// fallback for runs GitHub never issues an OIDC token to, such as fork PRs.
function hardenRunnerEnv(token, env = process.env) {
  const { "INPUT_API-KEY": _ignored, ...inherited } = { ...env, ...registrationInputs(env) };
  if (token === null) {
    return {
      ...inherited,
      "INPUT_DISABLE-SUDO": "false",
      "INPUT_USE-POLICY-STORE": "false",
    };
  }
  if (!/^\S{20,4096}$/.test(token)) {
    throw new Error("stored Step Security API key is invalid");
  }
  return {
    ...inherited,
    "INPUT_API-KEY": token,
    "INPUT_DISABLE-SUDO": "false",
    "INPUT_USE-POLICY-STORE": "true",
  };
}

function runHardenRunner(phase, token, { env = process.env } = {}) {
  const relative = entrypoints[phase];
  if (!relative) throw new Error(`invalid Harden Runner phase: ${phase}`);
  const script = path.join(
    __dirname,
    "../../vendor/step-security/harden-runner",
    relative,
  );
  const result = spawnSync(process.execPath, [script], {
    // Keep the API key scoped to Harden Runner instead of exporting it to the
    // environment inherited by later workflow steps.
    env: hardenRunnerEnv(token, env),
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Harden Runner ${phase} failed (exit ${result.status})`);
  }
}

function runHardenRunnerAsync(phase, token, { env = process.env, launch = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const relative = entrypoints[phase];
    if (!relative) throw new Error(`invalid Harden Runner phase: ${phase}`);
    const script = path.join(__dirname, "../../vendor/step-security/harden-runner", relative);
    const child = launch(process.execPath, [script], {
      env: hardenRunnerEnv(token, env),
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Harden Runner ${phase} failed (${signal ? `signal ${signal}` : `exit ${code}`})`));
    });
  });
}

module.exports = { hardenRunnerEnv, registrationInputs, runHardenRunner, runHardenRunnerAsync };
