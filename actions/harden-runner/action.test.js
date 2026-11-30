const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const os = require("node:os");
const vm = require("node:vm");
const { hardenRunnerEnv } = require("./run.cjs");
const { main: preMain } = require("./pre.cjs");
const { main: mainMain } = require("./main.cjs");
const { main: postMain } = require("./post.cjs");

const manifest = fs.readFileSync(path.join(__dirname, "action.yml"), "utf8");
const workflowsDirectory = path.join(__dirname, "../../.github/workflows");
const reusableWorkflowPattern =
  /uses:\s+(?:tempoxyz\/gh-actions\/\.github\/workflows\/([^\s@#]+)@[0-9a-f]{40}|\.\/\.github\/workflows\/([^\s#]+))/g;
const wrapperPattern =
  /uses:\s+tempoxyz\/gh-actions\/actions\/secure-runner@[0-9a-f]{40}/;

function usesSecureRunner(filename, visited = new Set()) {
  if (visited.has(filename)) return false;
  visited.add(filename);
  const workflow = fs.readFileSync(
    path.join(workflowsDirectory, filename),
    "utf8",
  );
  if (wrapperPattern.test(workflow)) return true;
  return [...workflow.matchAll(reusableWorkflowPattern)].some(
    (match) => usesSecureRunner(match[1] || match[2], visited),
  );
}

function isEnsureSecureRunnerJob(jobBlock) {
  const steps = jobBlock.split(/\n    steps:\s*\n/, 2)[1];
  if (!steps || /^\s+run:/m.test(steps)) return false;
  const uses = [...steps.matchAll(/^\s+(?:- )?uses:\s+(\S+)/gm)].map((m) => m[1]);
  return (
    uses.length > 0 &&
    uses.some((u) => /^tempoxyz\/gh-actions\/actions\/ensure-secure-runner@[0-9a-f]{40}$/.test(u)) &&
    uses.every((u) => /^tempoxyz\/gh-actions\/actions\/ensure-secure-runner@[0-9a-f]{40}$/.test(u) || u.startsWith("actions/checkout@"))
  );
}

for (const check of ["fmt", "clippy", "deny", "typos"]) {
  test(`${check} component runs directly with its inputs and Secure Runner`, () => {
    const workflow = fs.readFileSync(
      path.join(workflowsDirectory, `rust-${check}.yml`),
      "utf8",
    );
    assert.match(workflow, /^permissions: \{\}$/m);
    assert.match(workflow, /^    steps:/m);
    assert.doesNotMatch(workflow, /uses: .*\.github\/workflows\//);
    assert.doesNotMatch(workflow, /run-(?:clippy|fmt|typos|deny):|lint-success:/);
    const mappings = {
      "runs-on": "runner",
      "timeout-minutes": "timeout-minutes",
      ...(check !== "typos" ? { RUST_TOOLCHAIN: "rust-toolchain" } : {}),
      ...(check === "fmt" ? { FMT_FLAGS: "flags" } : {}),
      ...(check === "clippy"
        ? { CLIPPY_FLAGS: "flags", submodules: "checkout-submodules" }
        : {}),
      ...(check === "deny" ? { "rust-version": "rust-toolchain", arguments: "flags" } : {}),
    };
    for (const [target, input] of Object.entries(mappings)) {
      assert.ok(workflow.includes(target + ": ${{ inputs." + input + " }}"));
      assert.match(workflow, new RegExp(`^      ${input}:\\n`, "m"));
    }
    if (check !== "typos") {
      assert.match(
        workflow,
        new RegExp(`rust-toolchain:\\n(?:        [^\\n]+\\n)*        default: ${check === "deny" ? "stable" : "nightly"}`),
      );
    }
    assert.match(
      workflow,
      /runner:\n(?:        [^\n]+\n)*        default: ubuntu-latest/,
    );
    assert.match(workflow, /^      contents: read$/m);
    assert.match(workflow, /^      id-token: write$/m);
    assert.ok(usesSecureRunner(`rust-${check}.yml`));
  });
}

test("exchanges the STS credential before Harden Runner's pre-job hook", () => {
  assert.match(
    manifest,
    /step-security-sts-host:\n\s+description:[^\n]+\n\s+required: false\n\s+default: "ss-sts\.tempoxyz\.net"/,
  );
  assert.doesNotMatch(manifest, /\bdev:/);
  assert.match(manifest, /using: "node24"/);
  assert.match(manifest, /pre: "pre\.cjs"/);
  const pre = fs.readFileSync(path.join(__dirname, "pre.cjs"), "utf8");
  assert.ok(
    pre.indexOf("await exchange(") <
      pre.indexOf("startHardenRunner(run, result.token,"),
    "the STS exchange must finish before Harden Runner initializes",
  );
  const env = hardenRunnerEnv("step_test_short_lived_api_key", {
    EXISTING: "preserved",
  });
  assert.equal(env["INPUT_API-KEY"], "step_test_short_lived_api_key");
  assert.equal(env["INPUT_USE-POLICY-STORE"], "true");
  assert.equal(env.EXISTING, "preserved");
  assert.ok(
    fs.existsSync(
      path.join(
        __dirname,
        "../../vendor/step-security/harden-runner/dist/pre/index.js",
      ),
    ),
    "the pinned Harden Runner pre-job bundle must be vendored",
  );
  const implementation = ["pre.cjs", "main.cjs", "post.cjs", "run.cjs", "annotations.cjs"]
    .map((filename) => fs.readFileSync(path.join(__dirname, filename), "utf8"))
    .join("\n");
  assert.doesNotMatch(
    `${manifest}\n${implementation}`,
    /harden-runner-token|STEPSECURITY_API_KEY|GITHUB_ENV/,
  );
});

function stateFile() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "harden-runner-"));
  return path.join(directory, "state");
}

function capturedLogs(callback) {
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  return Promise.resolve()
    .then(callback)
    .finally(() => {
      console.log = original;
    })
    .then((value) => ({ value, lines }));
}

const oidcEnv = {
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.githubusercontent.com/oidc",
};

test("runs Harden Runner with the inline policy when no OIDC token is available", () => {
  const env = hardenRunnerEnv(null, {
    "INPUT_API-KEY": "must-not-leak",
    "INPUT_EGRESS-POLICY": "block",
    "INPUT_ALLOWED-ENDPOINTS": "github.com:443",
  });
  assert.equal(env["INPUT_API-KEY"], undefined);
  assert.equal(env["INPUT_USE-POLICY-STORE"], "false");
  assert.equal(env["INPUT_DISABLE-SUDO"], "false");
  assert.equal(env["INPUT_EGRESS-POLICY"], "block");
  assert.equal(env["INPUT_ALLOWED-ENDPOINTS"], "github.com:443");
  assert.throws(() => hardenRunnerEnv(""), /API key is invalid/);
});

test("pre falls back to the inline policy only for pull_request runs without OIDC", async () => {
  const calls = [];
  const run = (phase, token) => calls.push([phase, token]);
  const exchange = async () => {
    throw new Error("the STS must not be contacted without an OIDC token");
  };

  const pushState = stateFile();
  await assert.rejects(
    preMain({
      env: { GITHUB_EVENT_NAME: "push", GITHUB_STATE: pushState },
      run,
      exchange,
    }),
    /ACTIONS_ID_TOKEN_REQUEST_TOKEN is missing.*id-token: write.*event: push/,
  );
  await assert.rejects(
    preMain({
      env: { GITHUB_EVENT_NAME: "pull_request_target", GITHUB_STATE: pushState },
      run,
      exchange,
    }),
    /id-token: write/,
  );
  assert.deepEqual(calls, []);
  assert.ok(!fs.existsSync(pushState));

  const prState = stateFile();
  const { lines } = await capturedLogs(() =>
    preMain({
      env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_STATE: prState },
      run,
      exchange,
    }),
  );
  assert.deepEqual(calls, [["pre", null]]);
  assert.equal(fs.readFileSync(prState, "utf8"), "inline_policy=true\n");
  assert.ok(
    lines.some((line) => /^::warning::.*fork pull requests never receive one/.test(line)),
    lines.join("\n"),
  );
});

test("pre exchanges the STS credential whenever an OIDC token is available", async () => {
  const calls = [];
  const endpoints = [];
  const state = stateFile();
  await capturedLogs(() =>
    preMain({
      env: { ...oidcEnv, GITHUB_EVENT_NAME: "pull_request", GITHUB_STATE: state },
      run: (phase, token) => calls.push([phase, token]),
      exchange: async (endpoint) => {
        endpoints.push(endpoint);
        return {
          token: "step_test_short_lived_api_key",
          leaseId: "11111111-1111-4111-8111-111111111111",
          rawHost: "ss-sts.tempoxyz.net",
        };
      },
    }),
  );
  assert.deepEqual(endpoints, ["ss-sts.tempoxyz.net"]);
  assert.deepEqual(calls, [["pre", "step_test_short_lived_api_key"]]);
  assert.equal(
    fs.readFileSync(state, "utf8"),
    "token=step_test_short_lived_api_key\n" +
      "lease_id=11111111-1111-4111-8111-111111111111\n" +
      "sts_host=ss-sts.tempoxyz.net\n",
  );
});

test("the lease registration reaches Harden Runner during setup, main, and cleanup", async () => {
  const state = stateFile();
  const token = "step_test_short_lived_api_key";
  const calls = [];
  const run = (phase, apiKey, { env }) => {
    const child = hardenRunnerEnv(apiKey, env);
    calls.push([phase, child.INPUT_CUSTOMER, child["INPUT_SERVER-NAME"]]);
  };
  const inputs = { INPUT_CUSTOMER: "", "INPUT_SERVER-NAME": "" };
  await capturedLogs(() =>
    preMain({
      env: { ...oidcEnv, ...inputs, GITHUB_STATE: state, GITHUB_SERVER_URL: "https://github.example.com" },
      run,
      exchange: async () => ({
        token,
        leaseId: "11111111-1111-4111-8111-111111111111",
        rawHost: "ss-sts.tempoxyz.net",
        registration: { customer: "example-customer", serverName: "example-server" },
      }),
    }),
  );
  const savedState = Object.fromEntries(
    fs.readFileSync(state, "utf8").trimEnd().split("\n").map((line) => {
      const [key, value] = line.split("=", 2);
      return [`STATE_${key}`, value];
    }),
  );
  const env = { ...inputs, ...savedState };
  mainMain({ env, run });
  let revoked = false;
  await postMain({ env, run, revoke: async () => { revoked = true; } });

  assert.deepEqual(calls, [
    ["pre", "example-customer", "example-server"],
    ["main", "example-customer", "example-server"],
    ["post", "example-customer", "example-server"],
  ]);
  assert.equal(revoked, true);
});

test("explicit enterprise inputs override the STS lease registration", () => {
  const env = hardenRunnerEnv("step_test_short_lived_api_key", {
    STATE_step_security_customer: "example-customer",
    STATE_step_security_server_name: "example-server",
    INPUT_CUSTOMER: "explicit-customer",
    "INPUT_SERVER-NAME": "explicit-server",
  });
  assert.equal(env.INPUT_CUSTOMER, "explicit-customer");
  assert.equal(env["INPUT_SERVER-NAME"], "explicit-server");
});

test("Enterprise Cloud retains the normal policy-store path in every vendor bundle", () => {
  const vendor = path.join(__dirname, "../../vendor/step-security/harden-runner");
  for (const entry of ["dist/pre/index.js", "dist/index.js", "dist/post/index.js"]) {
    const source = fs.readFileSync(path.join(vendor, entry), "utf8");
    const classifier = source.match(/^function (?:common_)?isGHES\([^\n]+\) \{[\s\S]*?^\}/m);
    assert.ok(classifier, `GHES detection is missing from ${entry}`);
    const isGHES = vm.runInNewContext(`(${classifier[0]})`, { URL });
    assert.equal(isGHES("https://company.ghe.com"), false, entry);
    assert.equal(isGHES("https://github.com/"), false, entry);
    assert.equal(isGHES("https://github.example.com"), true, entry);
    assert.equal(isGHES("https://company.ghe.com.example.org"), true, entry);
  }
});

test("a successful lease without GHES registration warns, uses the inline policy, and is revoked", async () => {
  const state = stateFile();
  const calls = [];
  const run = (phase, token) => calls.push([phase, token]);
  const result = {
    token: "step_test_short_lived_api_key",
    leaseId: "11111111-1111-4111-8111-111111111111",
    rawHost: "example.net",
  };
  const { lines } = await capturedLogs(() =>
    preMain({
      env: {
        ...oidcEnv,
        GITHUB_STATE: state,
        GITHUB_SERVER_URL: "https://github.example.com",
        INPUT_CUSTOMER: "explicit-customer",
        "INPUT_SERVER-NAME": " ",
        "INPUT_EGRESS-POLICY": "block",
      },
      run,
      exchange: async () => result,
    }),
  );
  assert.ok(lines.some((line) =>
    line.startsWith("::warning title=StepSecurity policy store unavailable::") &&
    line.includes("both customer and server-name") &&
    line.includes("inline block policy"),
  ));
  const saved = fs.readFileSync(state, "utf8");
  assert.match(saved, /^inline_policy=true$/m);
  assert.match(saved, /^lease_id=11111111-1111-4111-8111-111111111111$/m);
  const env = { STATE_inline_policy: "true", STATE_token: result.token };
  mainMain({ env, run });
  let revoked = false;
  await postMain({ env, run, revoke: async () => { revoked = true; } });
  assert.deepEqual(calls, [["pre", null], ["main", null], ["post", null]]);
  assert.equal(revoked, true);
});

test("Enterprise Cloud and GHES with manual registration use a lease without registration metadata", async () => {
  for (const inputs of [
    { GITHUB_SERVER_URL: "https://company.ghe.com" },
    {
      GITHUB_SERVER_URL: "https://github.example.com",
      INPUT_CUSTOMER: "explicit-customer",
      "INPUT_SERVER-NAME": "explicit-server",
    },
  ]) {
    const state = stateFile();
    const token = "step_test_short_lived_api_key";
    const calls = [];
    const { lines } = await capturedLogs(() =>
      preMain({
        env: { ...oidcEnv, ...inputs, GITHUB_STATE: state },
        run: (phase, key) => calls.push([phase, key]),
        exchange: async () => ({
          token,
          leaseId: "11111111-1111-4111-8111-111111111111",
          rawHost: "example.net",
        }),
      }),
    );
    assert.deepEqual(calls, [["pre", token]]);
    assert.doesNotMatch(lines.join("\n"), /::warning/);
    assert.doesNotMatch(fs.readFileSync(state, "utf8"), /inline_policy/);
  }
});

test("skips Harden Runner cleanly on Windows ARM64", async () => {
  const calls = [];
  const state = stateFile();
  const { lines } = await capturedLogs(() =>
    preMain({
      env: {
        ...oidcEnv,
        GITHUB_STATE: state,
        RUNNER_OS: "Windows",
        RUNNER_ARCH: "ARM64",
      },
      run: (phase, token) => calls.push([phase, token]),
      exchange: async () => {
        throw new Error("the STS must not be contacted on an unsupported runner");
      },
    }),
  );

  assert.deepEqual(calls, []);
  assert.equal(fs.readFileSync(state, "utf8"), "unsupported_platform=true\n");
  assert.ok(
    lines.some((line) => /^::warning::Harden Runner does not support Windows ARM64/.test(line)),
    lines.join("\n"),
  );

  mainMain({
    env: { STATE_unsupported_platform: "true" },
    run: (phase, token) => calls.push([phase, token]),
  });
  let revocations = 0;
  await postMain({
    env: { STATE_unsupported_platform: "true" },
    run: (phase, token) => calls.push([phase, token]),
    revoke: async () => {
      revocations += 1;
    },
  });
  assert.deepEqual(calls, []);
  assert.equal(revocations, 0);
});

test("explicit disable-enforcement mode skips every Harden Runner entrypoint", async () => {
  const calls = [];
  const state = stateFile();
  const { lines } = await capturedLogs(() =>
    preMain({
      env: {
        ...oidcEnv,
        GITHUB_STATE: state,
        "INPUT_DISABLE-ENFORCEMENT": "true",
      },
      run: (phase, token) => calls.push([phase, token]),
      exchange: async () => {
        throw new Error("the STS must not be contacted when enforcement is disabled");
      },
    }),
  );

  assert.deepEqual(calls, []);
  assert.equal(fs.readFileSync(state, "utf8"), "enforcement_disabled=true\n");
  assert.ok(
    lines.some((line) => /^::warning::Runner security enforcement was explicitly disabled/.test(line)),
    lines.join("\n"),
  );

  mainMain({
    env: { STATE_enforcement_disabled: "true" },
    run: (phase, token) => calls.push([phase, token]),
  });
  let revocations = 0;
  await postMain({
    env: { STATE_enforcement_disabled: "true" },
    run: (phase, token) => calls.push([phase, token]),
    revoke: async () => {
      revocations += 1;
    },
  });
  assert.deepEqual(calls, []);
  assert.equal(revocations, 0);
});

test("main and post honour the inline-policy state", async () => {
  const calls = [];
  const run = (phase, token) => calls.push([phase, token]);

  mainMain({ env: { STATE_inline_policy: "true" }, run });
  mainMain({ env: { STATE_token: "step_test_short_lived_api_key" }, run });
  assert.throws(() => mainMain({ env: {}, run }), /STATE_token is missing/);
  assert.deepEqual(calls, [
    ["main", null],
    ["main", "step_test_short_lived_api_key"],
  ]);

  calls.length = 0;
  let revocations = 0;
  const revoke = async () => {
    revocations += 1;
  };
  await postMain({ env: { STATE_inline_policy: "true" }, run, revoke });
  await postMain({ env: { STATE_token: "step_test_short_lived_api_key" }, run, revoke });
  await postMain({ env: {}, run, revoke });
  assert.deepEqual(calls, [
    ["post", null],
    ["post", "step_test_short_lived_api_key"],
  ]);
  assert.equal(revocations, 3);
});

test("post cleanup succeeds when the STS exchange did not mint a token", () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, "post.cjs")], {
    encoding: "utf8",
    env: { ...process.env, STATE_token: "" },
  });

  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.doesNotMatch(
    `${result.stdout}${result.stderr}`,
    /stored Step Security API key is invalid/,
  );
});

test("every repository workflow job uses the production Secure Runner wrapper", () => {
  let runnableJobs = 0;
  let protectedJobs = 0;

  for (const filename of fs
    .readdirSync(workflowsDirectory)
    .filter((entry) => entry.endsWith(".yml") || entry.endsWith(".yaml"))) {
    const workflow = fs.readFileSync(
      path.join(workflowsDirectory, filename),
      "utf8",
    );

    assert.doesNotMatch(
      workflow,
      /uses:\s+(?:step-security\/harden-runner|tempoxyz\/gh-actions\/actions\/harden-runner@)/,
      `${filename} must use the Secure Runner wrapper`,
    );
    assert.doesNotMatch(workflow, /STEP_SECURITY_STS_(?:DEV|PRD)_URL/);

    const jobBlocks = workflow.split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/);
    for (const jobBlock of jobBlocks) {
      const runsOnRunner = /^    runs-on:/m.test(jobBlock);
      const reusableWorkflow = [...jobBlock.matchAll(reusableWorkflowPattern)][0];
      const usesProtectedWorkflow =
        reusableWorkflow &&
        usesSecureRunner(reusableWorkflow[1] || reusableWorkflow[2]);
      if (!runsOnRunner && !reusableWorkflow) continue;

      runnableJobs += 1;
      // The job that runs ensure-secure-runner is the one job allowed to skip the wrapper: it
      // only checks out the repository and reads workflow files, and the check itself passes
      // such a job only while its steps are nothing but checkout and ensure-secure-runner.
      if (isEnsureSecureRunnerJob(jobBlock)) {
        protectedJobs += 1;
        continue;
      }
      assert.match(
        jobBlock,
        /^    permissions:\n(?:      [^\n]+\n)*      id-token: write$/m,
        `${filename} must grant id-token: write for the STS exchange`,
      );
      if (usesProtectedWorkflow) {
        protectedJobs += 1;
      } else {
        const steps = jobBlock.split(/\n    steps:\s*\n/, 2)[1] || "";
        assert.match(
          steps,
          new RegExp(
            "^(?:\\s*#[^\\n]*\\n)*\\s*- (?:name:[^\\n]+\\n\\s+)?uses:\\s+tempoxyz/gh-actions/actions/secure-runner@[0-9a-f]{40}[^\\n]*",
          ),
          `${filename} must use the Secure Runner wrapper as the first step of every runnable job`,
        );
        protectedJobs += 1;
      }
    }
  }

  assert.ok(runnableJobs > 0, "expected at least one runnable workflow job");
  assert.equal(protectedJobs, runnableJobs);
});

const degradedAnnotation = (host, reason, policy = "audit") =>
  "::warning title=StepSecurity policy store unavailable::" +
  `Could not obtain a StepSecurity policy-store credential from ${host}: ` +
  `${reason}. Harden Runner is running in ${policy} mode from the workflow's ` +
  "inline egress policy, without the StepSecurity policy store, so stored " +
  "egress policies are not applied to this job.";

test("pre degrades to the inline policy whenever no STS credential can be obtained", async () => {
  const failures = [
    ["push", "Step Security STS exchange failed (HTTP 503): upstream\nunavailable"],
    ["pull_request", "Step Security STS exchange failed: HTTPS request timed out"],
    ["workflow_dispatch", "Step Security STS exchange failed: HTTPS request failed"],
    ["push", "Step Security STS exchange failed: Rate limit retry delay (121s) exceeds the 2 minute limit"],
    ["push", "Step Security STS response is invalid"],
    ["push", "Step Security STS exchange failed (HTTP 403): repository is not authorized"],
    ["push", "Step Security STS exchange failed (HTTP 404)"],
    ["push", "GitHub OIDC request failed (HTTP 401)"],
    ["push", "GitHub OIDC request failed: HTTPS request timed out"],
  ];
  for (const [event, reason] of failures) {
    const calls = [];
    const state = stateFile();
    const { lines } = await capturedLogs(() =>
      preMain({
        env: {
          ...oidcEnv,
          GITHUB_EVENT_NAME: event,
          GITHUB_STATE: state,
          "INPUT_STEP-SECURITY-STS-HOST": "ss-sts.tempoxyz.dev",
        },
        run: (phase, token) => calls.push([phase, token]),
        exchange: async () => {
          throw new Error(reason);
        },
      }),
    );

    assert.deepEqual(calls, [["pre", null]], reason);
    assert.equal(fs.readFileSync(state, "utf8"), "inline_policy=true\n", reason);
    assert.deepEqual(
      lines.filter((line) => line.startsWith("::")),
      [degradedAnnotation("ss-sts.tempoxyz.dev", reason.replaceAll("\n", "%0A"))],
      reason,
    );
  }
});

test("pre reports a paused Step Security STS as disabled with its reason", async () => {
  const { ServiceDisabledError } = require("../step-security-sts/status.cjs");
  const calls = [];
  const state = stateFile();
  const summary = summaryFile();
  const { lines } = await capturedLogs(() =>
    preMain({
      env: {
        ...oidcEnv,
        GITHUB_STATE: state,
        GITHUB_STEP_SUMMARY: summary,
        "INPUT_STEP-SECURITY-STS-HOST": "ss-sts.tempoxyz.dev",
        "INPUT_EGRESS-POLICY": "block",
      },
      run: (phase, token) => calls.push([phase, token]),
      exchange: async () => {
        throw new ServiceDisabledError("Step Security STS", "ss-sts.tempoxyz.dev", "Paused");
      },
    }),
  );
  assert.deepEqual(calls, [["pre", null]]);
  assert.equal(fs.readFileSync(state, "utf8"), "inline_policy=true\n");
  const message =
    "The Step Security STS is disabled: Paused. Harden Runner is running in block mode " +
    "from the workflow's inline egress policy, without the StepSecurity policy store, so stored egress " +
    "policies are not applied to this job.";
  assert.deepEqual(
    lines.filter((line) => line.startsWith("::")),
    [`::warning title=Step Security STS disabled::${message}`],
  );
  assert.equal(fs.readFileSync(summary, "utf8"), `> ⚠️ **Step Security STS disabled:** ${message}\n`);
});

test("the degraded annotation names the caller's inline egress policy", async () => {
  const state = stateFile();
  const { lines } = await capturedLogs(() =>
    preMain({
      env: {
        ...oidcEnv,
        GITHUB_STATE: state,
        "INPUT_EGRESS-POLICY": "block",
      },
      run: () => {},
      exchange: async () => {
        throw new Error("Step Security STS exchange failed (HTTP 502)");
      },
    }),
  );
  assert.deepEqual(
    lines.filter((line) => line.startsWith("::")),
    [
      degradedAnnotation(
        "ss-sts.tempoxyz.net",
        "Step Security STS exchange failed (HTTP 502)",
        "block",
      ),
    ],
  );
});

test("pre still fails on an invalid STS host input before any request", async () => {
  const calls = [];
  const state = stateFile();
  const { lines } = await capturedLogs(() =>
    assert.rejects(
      preMain({
        env: {
          ...oidcEnv,
          GITHUB_STATE: state,
          "INPUT_STEP-SECURITY-STS-HOST": "https://ss-sts.tempoxyz.net",
        },
        run: (phase, token) => calls.push([phase, token]),
        exchange: async () => {
          throw new Error("the STS must not be contacted with an invalid host");
        },
      }),
      /host must be a hostname/,
    ),
  );
  assert.deepEqual(calls, []);
  assert.ok(!fs.existsSync(state));
  assert.deepEqual(lines.filter((line) => line.startsWith("::")), []);
});

test("main and post treat a degraded run like the fork fallback", async () => {
  const calls = [];
  const run = (phase, token) => calls.push([phase, token]);
  mainMain({ env: { STATE_inline_policy: "true" }, run });
  let revocations = 0;
  await postMain({
    env: { STATE_inline_policy: "true", STATE_token: "" },
    run,
    revoke: async () => {
      revocations += 1;
    },
  });
  assert.deepEqual(calls, [["main", null], ["post", null]]);
  assert.equal(revocations, 1);
});

const startFailure = (phase) => {
  throw new Error(`Harden Runner ${phase} failed (exit 1)`);
};
const startFailedAnnotation =
  "::warning title=Harden Runner unavailable::Harden Runner did not start " +
  "(Harden Runner pre failed (exit 1)). This job is running without Harden " +
  "Runner's runtime monitoring and egress enforcement.";

test("pre degrades when Harden Runner's own pre-job entrypoint fails", async () => {
  const state = stateFile();
  const { lines } = await capturedLogs(() =>
    preMain({
      env: { ...oidcEnv, GITHUB_STATE: state },
      run: startFailure,
      exchange: async () => ({
        token: "step_test_short_lived_api_key",
        leaseId: "11111111-1111-4111-8111-111111111111",
        rawHost: "ss-sts.tempoxyz.net",
      }),
    }),
  );
  assert.equal(
    fs.readFileSync(state, "utf8"),
    "token=step_test_short_lived_api_key\n" +
      "lease_id=11111111-1111-4111-8111-111111111111\n" +
      "sts_host=ss-sts.tempoxyz.net\n" +
      "start_failed=true\n",
    "the lease must stay recorded so the post hook still revokes it",
  );
  assert.deepEqual(lines.filter((line) => line.startsWith("::warning")), [startFailedAnnotation]);

  // The inline-policy fallback degrades the same way.
  const forkState = stateFile();
  const fork = await capturedLogs(() =>
    preMain({
      env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_STATE: forkState },
      run: startFailure,
      exchange: async () => assert.fail("no OIDC token, so no exchange"),
    }),
  );
  assert.equal(fs.readFileSync(forkState, "utf8"), "inline_policy=true\nstart_failed=true\n");
  const forkWarnings = fork.lines.filter((line) => line.startsWith("::warning"));
  assert.equal(forkWarnings.length, 2, fork.lines.join("\n"));
  assert.match(forkWarnings[0], /^::warning::GitHub issued no OIDC token/);
  assert.equal(forkWarnings[1], startFailedAnnotation);
});

test("main skips Harden Runner after a failed start", () => {
  const calls = [];
  const run = (phase, token) => calls.push([phase, token]);
  mainMain({ env: { STATE_start_failed: "true", STATE_token: "step_test_short_lived_api_key" }, run });
  mainMain({ env: { STATE_start_failed: "true", STATE_inline_policy: "true" }, run });
  assert.deepEqual(calls, []);
});

test("post cleans up best-effort after a failed start and still revokes the lease", async () => {
  let revocations = 0;
  const revoke = async () => {
    revocations += 1;
  };
  const run = (phase) => {
    throw new Error(`Harden Runner ${phase} failed (exit 1)`);
  };

  const { lines } = await capturedLogs(() =>
    postMain({
      env: { STATE_start_failed: "true", STATE_token: "step_test_short_lived_api_key" },
      run,
      revoke,
    }),
  );
  assert.equal(revocations, 1);
  assert.deepEqual(lines.filter((line) => line.startsWith("::warning")), [
    "::warning title=Harden Runner unavailable::Harden Runner post-job cleanup failed " +
      "after Harden Runner did not start (Harden Runner post failed (exit 1)).",
  ]);

  // A post-job failure after a normal start still fails the job.
  await assert.rejects(
    postMain({ env: { STATE_token: "step_test_short_lived_api_key" }, run, revoke }),
    /Harden Runner post failed/,
  );
  assert.equal(revocations, 2, "revocation is attempted even when cleanup fails");
});

function summaryFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "harden-runner-summary-")), "summary.md");
}

// Reconstructs the summary line a warning annotation should have produced.
function summaryFor(annotation) {
  const match = /^::warning(?: title=([^:]*))?::(.*)$/.exec(annotation);
  assert.ok(match, annotation);
  const unescape = (value) =>
    value.replaceAll("%0A", "\n").replaceAll("%0D", "\r").replaceAll("%3A", ":").replaceAll("%2C", ",").replaceAll("%25", "%");
  const title = match[1] === undefined ? "Harden Runner" : unescape(match[1]);
  return `> ⚠️ **${title}:** ${unescape(match[2]).replace(/\s*\r?\n\s*/g, " ")}`;
}

test("every pre-job warning is mirrored into the step summary", async () => {
  const scenarios = [
    {
      name: "STS unavailable",
      env: { ...oidcEnv },
      exchange: async () => {
        throw new Error("Step Security STS exchange failed (HTTP 503): upstream\nunavailable");
      },
      run: () => {},
    },
    {
      name: "fork inline policy",
      env: { GITHUB_EVENT_NAME: "pull_request" },
      exchange: async () => assert.fail("no exchange without OIDC"),
      run: () => {},
    },
    {
      name: "enforcement disabled",
      env: { ...oidcEnv, "INPUT_DISABLE-ENFORCEMENT": "true" },
      exchange: async () => assert.fail("no exchange when disabled"),
      run: () => {},
    },
    {
      name: "unsupported platform",
      env: { ...oidcEnv, RUNNER_OS: "Windows", RUNNER_ARCH: "ARM64" },
      exchange: async () => assert.fail("no exchange on an unsupported runner"),
      run: () => {},
    },
    {
      name: "Harden Runner did not start",
      env: { ...oidcEnv },
      exchange: async () => ({
        token: "step_test_short_lived_api_key",
        leaseId: "11111111-1111-4111-8111-111111111111",
        rawHost: "ss-sts.tempoxyz.net",
      }),
      run: startFailure,
    },
    {
      name: "STS disabled",
      env: { ...oidcEnv },
      exchange: async () => {
        const { ServiceDisabledError } = require("../step-security-sts/status.cjs");
        throw new ServiceDisabledError("Step Security STS", "ss-sts.tempoxyz.net", "Paused");
      },
      run: () => {},
    },
  ];
  for (const scenario of scenarios) {
    const summary = summaryFile();
    const { lines } = await capturedLogs(() =>
      preMain({
        env: { ...scenario.env, GITHUB_STATE: stateFile(), GITHUB_STEP_SUMMARY: summary },
        run: scenario.run,
        exchange: scenario.exchange,
      }),
    );
    const warnings = lines.filter((line) => line.startsWith("::warning"));
    assert.ok(warnings.length > 0, scenario.name);
    assert.equal(
      fs.readFileSync(summary, "utf8"),
      warnings.map((line) => `${summaryFor(line)}\n`).join(""),
      scenario.name,
    );
    assert.doesNotMatch(fs.readFileSync(summary, "utf8"), /\n>[^\n]*\n>/, "one summary line per warning");
  }

  // No summary file means no summary, not an error.
  const { lines } = await capturedLogs(() =>
    preMain({
      env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_STATE: stateFile() },
      run: () => {},
      exchange: async () => assert.fail("no exchange without OIDC"),
    }),
  );
  assert.equal(lines.filter((line) => line.startsWith("::warning")).length, 1);
});

test("the post-job cleanup warning is mirrored into the step summary", async () => {
  const summary = summaryFile();
  await capturedLogs(() =>
    postMain({
      env: {
        STATE_start_failed: "true",
        STATE_token: "step_test_short_lived_api_key",
        GITHUB_STEP_SUMMARY: summary,
      },
      run: startFailure,
      revoke: async () => {},
    }),
  );
  assert.equal(
    fs.readFileSync(summary, "utf8"),
    "> ⚠️ **Harden Runner unavailable:** Harden Runner post-job cleanup failed after " +
      "Harden Runner did not start (Harden Runner post failed (exit 1)).\n",
  );
});
