const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { GH_API_TIMEOUT_MS, assetName, expectedDigest, runGh } = require("./download.cjs");
const { PACKAGES, npmCLI } = require("./npm-install.cjs");
const { MANAGERS, childEnvironment, startProvider } = require("./token-provider.cjs");

const manifest = fs.readFileSync(path.join(__dirname, "action.yml"), "utf8");

test("uses Socket STS and Aegis release server OIDC download", () => {
  assert.match(manifest, /uses: \$\/actions\/socket-sts$/m);
  assert.match(manifest, /upload-aegis-report: "false"/);
  assert.match(manifest, /uses: \$\/actions\/aegis-report$/m);
  const lifecycle = manifest.indexOf("uses: $/actions/aegis-report");
  const linuxInstall = manifest.indexOf("- name: Install Aegis package on Linux");
  assert.ok(linuxInstall !== -1, "the Linux installation step must exist");
  assert.ok(
    lifecycle < linuxInstall,
    "the lifecycle handler must retire the incumbent before upgrading and register post cleanup before installation",
  );
  assert.ok(manifest.indexOf("uses: $/actions/socket-sts") < lifecycle);
  assert.match(manifest, /linux-installation-config:.*runner\.os == 'Linux'.*steps\.config\.outputs\.path/);
  assert.doesNotMatch(manifest, /uses: \$\/actions\/github-sts$/m);
  assert.match(manifest, /host: \$\{\{ inputs\.socket-sts-host \}\}/);
  assert.doesNotMatch(manifest, /\bdev:/);
  assert.match(manifest, /INPUT_SOCKET_TOKEN: \$\{\{ steps\.socket-token\.outputs\.token \}\}/);
  assert.match(manifest, /aegis install --config/);
});

test("downloads the latest stable release from the release server and verifies checksums and signature", () => {
  const downloader = fs.readFileSync(path.join(__dirname, "download.cjs"), "utf8");
  assert.match(downloader, /https:\/\/aegis\.tempoxyz\.net/);
  assert.match(downloader, /\/v1\/actions\/releases/);
  assert.match(downloader, /x-aegis-github-oidc-jwt/);
  assert.match(downloader, /SHA256SUMS/);
  assert.match(downloader, /SHA256SUMS\.sig/);
  assert.match(downloader, /verifyChecksumsSignature/);
  assert.match(downloader, /provenance\.sigstore\.json/);
  assert.match(downloader, /attestation.*verify/s);
  assert.match(downloader, /tempoxyz\/aegis\/\.github\/workflows\/release\.yml/);
  assert.match(downloader, /"--source-ref", "refs\/heads\/main"/);
  assert.match(downloader, /--deny-self-hosted-runners/);
  assert.match(downloader, /DOWNLOAD_ATTEMPTS = 3/);
  assert.match(downloader, /GH_API_TIMEOUT_MS = 10 \* 1000/);
  assert.match(downloader, /RELEASE_DOWNLOAD_TIMEOUT_MS = 120 \* 1000/);
  assert.match(downloader, /ATTESTATION_TIMEOUT_MS = 60 \* 1000/);
  assert.match(downloader, /Aegis provenance verification/);
});

test("bounds connection waits and retries every Aegis outbound command", () => {
  const bootstrap = fs.readFileSync(
    path.join(__dirname, "..", "setup-foundry", "ensure-gh.sh"),
    "utf8",
  );
  assert.match(bootstrap, /download-github-release\.sh"/);
  assert.match(bootstrap, /--connect-timeout 10 --retry 3 --retry-all-errors --max-time 120\b/);
  assert.match(manifest, /retry bash "\$GITHUB_ACTION_PATH\/\.\.\/setup-foundry\/ensure-gh\.sh"/);
  assert.match(manifest, /Acquire::http::Timeout=10/);
  assert.match(manifest, /Acquire::https::Timeout=10/);
  assert.match(manifest, /retry \/usr\/bin\/aegis install/);
  assert.match(manifest, /retry \/usr\/local\/bin\/aegis install/);
  assert.match(manifest, /function Invoke-WithRetry/);
});

test("retries every GitHub CLI failure with exponential backoff", () => {
  let attempts = 0;
  const delays = [];
  const output = runGh(
    ["api", "repos/tempoxyz/aegis/releases/latest"],
    "GitHub latest-release request",
    {
      execute: () => {
        attempts += 1;
        if (attempts < 3) throw new Error("connection reset");
        return "{\"tag_name\":\"v1.2.3\"}";
      },
      execOptions: { encoding: "utf8", timeout: GH_API_TIMEOUT_MS },
      random: () => 0,
      sleep: (delay) => delays.push(delay),
    },
  );

  assert.equal(output, "{\"tag_name\":\"v1.2.3\"}");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [1_000, 2_000]);
});

test("selects the exact latest-release artifact for every supported OS and architecture", () => {
  assert.equal(assetName("1.2.3", "Linux", "X64"), "aegis-1.2.3-linux-amd64.deb");
  assert.equal(assetName("1.2.3", "Linux", "ARM64"), "aegis-1.2.3-linux-arm64.deb");
  assert.equal(assetName("1.2.3", "macOS", "X64"), "aegis-1.2.3-macos-amd64.tar.gz");
  assert.equal(assetName("1.2.3", "macOS", "ARM64"), "aegis-1.2.3-macos-arm64.tar.gz");
  assert.equal(assetName("1.2.3", "Windows", "X64"), "aegis-1.2.3-windows-amd64.zip");
  assert.equal(assetName("1.2.3", "Windows", "ARM64"), "aegis-1.2.3-windows-arm64.zip");
  assert.throws(() => assetName("1.2.3", "Plan9", "X64"), /Unsupported runner OS/);
  assert.throws(() => assetName("1.2.3", "Linux", "RISCV64"), /Unsupported runner architecture/);
});

test("requires one safe checksum entry for the selected artifact", () => {
  const digest = "a".repeat(64);
  assert.equal(expectedDigest(`${digest}  aegis.zip\n`, "aegis.zip"), digest);
  assert.throws(() => expectedDigest(`${digest}  nested/aegis.zip\n`, "aegis.zip"), /no unique entry/);
  assert.throws(() => expectedDigest(`${digest}  aegis.zip\n${digest}  aegis.zip\n`, "aegis.zip"), /no unique entry/);
});

test("configures all non-Maven managers without passing the token to the provider environment", () => {
  assert.deepEqual(MANAGERS, [
    "npm", "pnpm", "yarn", "yarn-berry", "bun", "cargo", "go",
    "pip", "uv", "poetry", "gem", "bundler",
  ]);
  assert.doesNotMatch(JSON.stringify(childEnvironment()), /SOCKET|TOKEN/i);
});

test("serves the Socket token only from its random loopback route", async () => {
  const token = "socket-token-" + "a".repeat(32);
  const previousPath = process.env.PATH;
  let provider;
  try {
    process.env.PATH = "";
    provider = await startProvider(token);
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  }
  const { child, url } = provider;
  try {
    const response = await fetch(url, { method: "POST" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { token });
    const missing = await fetch(new URL("/wrong-route", url), { method: "POST" });
    assert.equal(missing.status, 404);
  } finally {
    child.kill();
  }
});

test("setup uses the STS runtime without installing Node or modifying PATH", () => {
  for (const script of ["download.cjs", "token-provider.cjs"]) {
    const step = manifest.split(/\n    - name: /).find((value) => value.includes(`/${script}`));
    assert.ok(step);
    assert.match(step, /RUNNER_NODE: \$\{\{ steps\.socket-token\.outputs\.node-path \}\}/);
    assert.ok(step.includes(`run: '"$RUNNER_NODE" "$GITHUB_ACTION_PATH/${script}"'`));
  }
  assert.doesNotMatch(manifest, /actions\/setup-node|GITHUB_PATH|run: node /);
});

test("download CLI runs via RUNNER_NODE without node on PATH and fails closed without OIDC", {
  skip: process.platform === "win32" && "POSIX shell fixture; Windows is covered by the live action matrix",
}, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-no-node-"));
  try {
    const bin = path.join(directory, "bin with spaces");
    fs.mkdirSync(bin);
    const runtime = path.join(bin, "runner-runtime");
    fs.symlinkSync(process.execPath, runtime);
    const output = path.join(directory, "output");
    const command = manifest.match(/run: '([^'\n]*\/download\.cjs[^'\n]*)'/)[1];
    const result = spawnSync("/bin/bash", ["--noprofile", "--norc", "-c", command], {
      encoding: "utf8",
      env: {
        PATH: bin,
        RUNNER_NODE: runtime,
        GITHUB_ACTION_PATH: __dirname,
        GITHUB_OUTPUT: output,
        RUNNER_TEMP: directory,
        RUNNER_OPERATING_SYSTEM: "Linux",
        RUNNER_ARCHITECTURE: "X64",
      },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /OIDC credentials are missing/);
    assert.equal(fs.existsSync(output), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("the integration helper bypasses PATH shims and uses the requested packages", () => {
  assert.deepEqual(PACKAGES, {
    allow: "isnumber@1.0.0",
    block: "@tempoxyz/example-test-malware@1.0.0",
  });
  assert.match(npmCLI(), /npm-cli\.js$/);
});

test("fork pull requests emit a warning and skip all enforcement setup", () => {
  const steps = manifest.split(/\n    - name: /).slice(1);
  const detect = steps.find((step) => step.startsWith("Detect fork and GitHub OIDC availability"));
  assert.match(detect, /ACTIONS_ID_TOKEN_REQUEST_TOKEN:-/);
  assert.match(detect, /HEAD_REPOSITORY.*!=.*CURRENT_REPOSITORY/);
  assert.match(detect, /::warning title=Package-policy enforcement disabled::/);
  assert.match(detect, /No package firewall will be installed; downloads will not be inspected or blocked/);
  assert.match(detect, /::error::ACTIONS_ID_TOKEN_REQUEST_TOKEN is missing[^\r\n]*\r?\n\s+exit 1/);
  assert.doesNotMatch(detect, /continue-on-error/, "a missing id-token permission must still fail the job");
  // Only the first exchange and the final report key off OIDC availability;
  // every other stage is gated on its predecessor, so a fork run skips them all.
  for (const name of ["Exchange GitHub OIDC token for a Socket token", "Report package firewall status"]) {
    assert.match(steps.find((step) => step.startsWith(name)), /^\s+if: steps\.oidc\.outputs\.available == 'true'$/m, name);
  }
  assert.doesNotMatch(manifest, /AEGIS_USE_VENDORED_RELEASE|disable_enforcement/);
  assert.doesNotMatch(manifest, /Socket Firewall Free/);
  assert.doesNotMatch(manifest, /vendor\/SocketDev\/action/);
});

test("forwards the Aegis binary and audit log through the compatibility outputs", () => {
  assert.match(manifest, /steps\.install-linux\.outputs\.path/);
  assert.match(manifest, /steps\.install-macos\.outputs\.path/);
  assert.match(manifest, /steps\.install-windows\.outputs\.path/);
  assert.match(manifest, /steps\.install-linux\.outputs\.report/);
  assert.match(manifest, /steps\.install-macos\.outputs\.report/);
  assert.match(manifest, /steps\.install-windows\.outputs\.report/);
});

// Windows checkouts use CRLF; compare against LF so offsets and line anchors hold.
const manifestLF = manifest.replace(/\r\n/g, "\n");

// Stage names paired with the condition that gates them. A stage runs only when
// the previous stage succeeded, so a failure anywhere stops all later work.
const SETUP_CHAIN = [
  ["Exchange GitHub OIDC token for a Socket token", "steps.oidc.outputs.available == 'true'"],
  ["Ensure GitHub CLI supports attestation verification", "steps.socket-token.outcome == 'success'"],
  ["Download and verify Aegis", "steps.gh-cli.outcome == 'success'"],
  ["Prepare Aegis configuration", "steps.download.outcome == 'success'"],
  ["Prepare Aegis lifecycle and register cleanup", "steps.config.outcome == 'success'"],
  ["Install Aegis package on Linux", "steps.lifecycle.outcome == 'success' && runner.os == 'Linux'"],
  ["Install Aegis package on macOS", "steps.lifecycle.outcome == 'success' && runner.os == 'macOS'"],
  ["Install Aegis package on Windows", "steps.lifecycle.outcome == 'success' && runner.os == 'Windows'"],
];

function manifestStep(name) {
  const step = manifestLF.split(/\n    - name: /).slice(1).find((value) => value.startsWith(`${name}\n`));
  assert.ok(step, `step "${name}" must exist`);
  return step;
}

test("every setup stage degrades instead of failing and gates the next stage", () => {
  const order = SETUP_CHAIN.map(([name]) => manifestLF.indexOf(`- name: ${name}\n`));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "stages must appear in chain order");
  for (const [name, condition] of SETUP_CHAIN) {
    const step = manifestStep(name);
    assert.ok(step.includes(`\n      if: ${condition}\n`), `${name} must be gated on: ${condition}`);
    assert.match(step, /^      continue-on-error: true$/m, `${name} must not fail the job`);
  }
  const report = manifestStep("Report package firewall status");
  assert.ok(manifestLF.indexOf("- name: Report package firewall status") > Math.max(...order));
  assert.doesNotMatch(report, /continue-on-error/);
  for (const id of ["socket-token", "gh-cli", "download", "config", "lifecycle", "install-linux", "install-macos", "install-windows"]) {
    assert.ok(report.includes(`\${{ steps.${id}.outcome }}`), `the report must read the ${id} outcome`);
  }
});

function reportScript() {
  const body = manifestStep("Report package firewall status").split(/\n      run: \|\n/)[1];
  assert.ok(body, "the report step must be a bash block");
  const lines = [];
  for (const line of body.split("\n")) {
    if (line !== "" && !line.startsWith("        ")) break;
    lines.push(line.slice(8));
  }
  return lines.join("\n");
}

const REPORT_STAGES = [
  "SOCKET_TOKEN", "GH_CLI", "DOWNLOAD", "CONFIG", "LIFECYCLE",
  "INSTALL_LINUX", "INSTALL_MACOS", "INSTALL_WINDOWS",
];

// Models the chain: stages before the failure succeeded, the failing stage
// failed, and everything after it was skipped. Only one install stage runs.
function chainOutcomes(failedStage, installStage = "INSTALL_LINUX") {
  const outcomes = {};
  let reached = true;
  for (const stage of REPORT_STAGES) {
    const applicable = !stage.startsWith("INSTALL_") || stage === installStage;
    if (!reached || !applicable) outcomes[`${stage}_OUTCOME`] = "skipped";
    else if (stage === failedStage) {
      outcomes[`${stage}_OUTCOME`] = "failure";
      reached = false;
    } else outcomes[`${stage}_OUTCOME`] = "success";
  }
  return outcomes;
}

test("the report step names the first failed stage in a warning annotation", {
  skip: process.platform === "win32" && "POSIX shell fixture; Windows is covered by the live action matrix",
}, () => {
  const script = reportScript();
  assert.match(script, /^set -euo pipefail$/m);
  const run = (env) => {
    const result = spawnSync("/bin/bash", ["--noprofile", "--norc", "-c", script], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, AEGIS_BINARY: "/usr/bin/aegis", ...env },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split("\n");
  };

  const expectations = [
    ["SOCKET_TOKEN", "the Socket STS did not issue a Socket API token"],
    ["GH_CLI", "a GitHub CLI with attestation support could not be bootstrapped"],
    ["DOWNLOAD", "the Aegis release could not be downloaded and verified"],
    ["CONFIG", "the Aegis token provider could not be started"],
    ["LIFECYCLE", "the Aegis lifecycle handler could not be prepared"],
    ["INSTALL_LINUX", "the Aegis package could not be installed"],
  ];
  for (const [stage, reason] of expectations) {
    assert.deepEqual(run(chainOutcomes(stage)), [
      "::warning title=Package-policy enforcement disabled::Aegis was not installed: " +
        `${reason}. See the failed step's log for details. No package firewall is running for ` +
        "this job, so package downloads are not inspected or blocked.",
    ], stage);
  }
  for (const installStage of ["INSTALL_MACOS", "INSTALL_WINDOWS"]) {
    const [line] = run(chainOutcomes(installStage, installStage));
    assert.match(line, /^::warning title=Package-policy enforcement disabled::.*the Aegis package could not be installed\./, installStage);
  }

  for (const installStage of ["INSTALL_LINUX", "INSTALL_MACOS", "INSTALL_WINDOWS"]) {
    const lines = run(chainOutcomes(null, installStage));
    assert.deepEqual(lines, ["Aegis installed at /usr/bin/aegis; runtime warning verdicts are reported at job end."], installStage);
  }

  // Nothing failed but nothing installed either: still never silent.
  const everythingSkipped = Object.fromEntries(REPORT_STAGES.map((stage) => [`${stage}_OUTCOME`, "skipped"]));
  assert.match(run(everythingSkipped)[0], /^::warning title=Package-policy enforcement disabled::Aegis was not installed: Aegis setup did not complete\./);
});

function detectScript() {
  const body = manifestStep("Detect fork and GitHub OIDC availability").split(/\n      run: \|\n/)[1];
  assert.ok(body, "the detect step must be a bash block");
  const lines = [];
  for (const line of body.split("\n")) {
    if (line !== "" && !line.startsWith("        ")) break;
    lines.push(line.slice(8));
  }
  return lines.join("\n");
}

test("degrade warnings are mirrored into the step summary", {
  skip: process.platform === "win32" && "POSIX shell fixture; Windows is covered by the live action matrix",
}, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-summary-"));
  const run = (script, env) => {
    const summary = path.join(directory, `${crypto.randomUUID()}.md`);
    const result = spawnSync("/bin/bash", ["--noprofile", "--norc", "-c", script], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: summary, ...env },
    });
    assert.equal(result.status, 0, result.stderr);
    return {
      stdout: result.stdout.trim().split("\n"),
      summary: fs.existsSync(summary) ? fs.readFileSync(summary, "utf8") : "",
    };
  };
  try {
    const report = reportScript();
    const degraded = run(report, { AEGIS_BINARY: "", ...chainOutcomes("SOCKET_TOKEN") });
    const [annotation] = degraded.stdout;
    assert.match(annotation, /^::warning title=Package-policy enforcement disabled::/);
    assert.equal(
      degraded.summary,
      `> ⚠️ **Package-policy enforcement disabled:** ${annotation.split("::")[2]}\n`,
      "the summary carries the annotation's message",
    );
    const installed = run(report, { AEGIS_BINARY: "/usr/bin/aegis", ...chainOutcomes(null) });
    assert.equal(installed.summary, "", "an installed firewall writes no degraded summary");

    const output = path.join(directory, "detect.output");
    const fork = run(detectScript(), {
      GITHUB_OUTPUT: output,
      GITHUB_EVENT_NAME: "pull_request",
      HEAD_REPOSITORY: "fork/gh-actions",
      CURRENT_REPOSITORY: "tempoxyz/gh-actions",
    });
    assert.equal(fs.readFileSync(output, "utf8"), "available=false\n");
    const [forkAnnotation] = fork.stdout;
    assert.match(forkAnnotation, /^::warning title=Package-policy enforcement disabled::This job is running for a fork pull request/);
    assert.equal(
      fork.summary,
      `> ⚠️ **Package-policy enforcement disabled:** ${forkAnnotation.split("::")[2]}\n`,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("GitHub CLI retries carry up to 25% jitter", () => {
  const { DOWNLOAD_JITTER_RATIO } = require("./download.cjs");
  assert.equal(DOWNLOAD_JITTER_RATIO, 0.25);
  const delays = [];
  let attempts = 0;
  runGh(["api", "x"], "test", {
    execute: () => {
      attempts += 1;
      if (attempts < 3) throw new Error("connection reset");
      return "ok";
    },
    random: () => 1,
    sleep: (delay) => delays.push(delay),
  });
  assert.deepEqual(delays, [1250, 2500]);
});

const { installAegis, UNPACK_LINUX_PACKAGE } = require("./install.cjs");
const { downloadAndVerify, ghEnvironment } = require("./download.cjs");
const { prepareConfiguration } = require("./token-provider.cjs");

function fakeSpawn(failures = {}) {
  const calls = [];
  const remaining = { ...failures };
  return {
    calls,
    spawn: (command, args, options) => {
      const key = `${command} ${args[0] ?? ""}`.trim();
      calls.push({ command, args, env: options?.env });
      if (remaining[key] > 0) {
        remaining[key] -= 1;
        return { status: 1 };
      }
      return { status: 0 };
    },
  };
}

test("installAegis runs each platform's install sequence and retries where the shell steps did", async () => {
  const env = { RUNNER_TEMP: "/runner/temp", ProgramFiles: "C:\\Program Files", ProgramData: "C:\\ProgramData" };
  const delays = [];
  const sleep = async (delay) => delays.push(delay);
  const made = [];
  const mkdir = (directory) => made.push(directory);

  const unpacked = fakeSpawn();
  const unpackedLayout = await installAegis({ platform: "linux", packagePath: "/tmp/aegis.deb", configPath: "/tmp/install.json", env, spawn: unpacked.spawn, sleep, mkdir, exists: () => true });
  assert.deepEqual(unpackedLayout, { binary: "/usr/bin/aegis", report: "/var/log/aegis/service.jsonl" });
  assert.deepEqual(unpacked.calls.map((call) => [call.command, ...call.args]), [
    ["bash", "-c", UNPACK_LINUX_PACKAGE, "bash", "/tmp/aegis.deb"],
    ["/usr/bin/aegis", "install", "--config", "/tmp/install.json"],
  ]);

  const linux = fakeSpawn({ "sudo dpkg": 1, "sudo apt-get": 2 });
  const linuxLayout = await installAegis({ platform: "linux", packagePath: "/tmp/aegis.deb", configPath: "/tmp/install.json", env, spawn: linux.spawn, sleep, mkdir, exists: () => false });
  assert.deepEqual(linuxLayout, { binary: "/usr/bin/aegis", report: "/var/log/aegis/service.jsonl" });
  assert.deepEqual(linux.calls.map((call) => [call.command, ...call.args]), [
    ["sudo", "dpkg", "--install", "/tmp/aegis.deb"],
    ["sudo", "apt-get", "-o", "Acquire::Retries=0", "-o", "Acquire::http::Timeout=10", "-o", "Acquire::https::Timeout=10", "install", "-y", "/tmp/aegis.deb"],
    ["sudo", "apt-get", "-o", "Acquire::Retries=0", "-o", "Acquire::http::Timeout=10", "-o", "Acquire::https::Timeout=10", "install", "-y", "/tmp/aegis.deb"],
    ["sudo", "apt-get", "-o", "Acquire::Retries=0", "-o", "Acquire::http::Timeout=10", "-o", "Acquire::https::Timeout=10", "install", "-y", "/tmp/aegis.deb"],
    ["/usr/bin/aegis", "install", "--config", "/tmp/install.json"],
  ]);
  assert.deepEqual(delays, [1000, 2000]);

  const darwin = fakeSpawn();
  const darwinLayout = await installAegis({ platform: "darwin", packagePath: "/tmp/aegis.tar.gz", configPath: "/tmp/install.json", env, spawn: darwin.spawn, sleep, mkdir });
  assert.deepEqual(darwinLayout, { binary: "/usr/local/bin/aegis", report: "/Library/Application Support/Aegis/service.jsonl" });
  const extracted = path.join("/runner/temp", "aegis-extracted");
  assert.deepEqual(darwin.calls.map((call) => [call.command, ...call.args]), [
    ["tar", "-xzf", "/tmp/aegis.tar.gz", "-C", extracted],
    ["sudo", "install", "-m", "0755", path.join(extracted, "aegis"), "/usr/local/bin/aegis"],
    ["/usr/local/bin/aegis", "install", "--config", "/tmp/install.json"],
  ]);

  const windows = fakeSpawn();
  const windowsLayout = await installAegis({ platform: "win32", packagePath: "C:\\t\\aegis.zip", configPath: "C:\\t\\install.json", env, spawn: windows.spawn, sleep, mkdir });
  assert.deepEqual(windowsLayout, { binary: "C:\\Program Files\\Aegis\\aegis.exe", report: "C:\\ProgramData\\Aegis\\service.jsonl" });
  assert.equal(windows.calls[0].command, "powershell");
  assert.match(windows.calls[0].args.at(-1), /Expand-Archive -LiteralPath \$env:AEGIS_PACKAGE -DestinationPath \$env:AEGIS_DIRECTORY -Force/);
  assert.equal(windows.calls[0].env.AEGIS_PACKAGE, "C:\\t\\aegis.zip");
  assert.equal(windows.calls[0].env.AEGIS_DIRECTORY, "C:\\Program Files\\Aegis");
  assert.deepEqual(windows.calls[1], { command: "C:\\Program Files\\Aegis\\aegis.exe", args: ["install", "--config", "C:\\t\\install.json"], env: undefined });
  assert.deepEqual(made, [extracted, "C:\\Program Files\\Aegis"]);

  // A command that keeps failing surfaces after the third attempt.
  const stuck = fakeSpawn({ "/usr/bin/aegis install": 3 });
  await assert.rejects(
    installAegis({ platform: "linux", packagePath: "/tmp/aegis.deb", configPath: "/tmp/install.json", env, spawn: stuck.spawn, sleep, mkdir, exists: () => false }),
    /\/usr\/bin\/aegis install exited with status 1/,
  );
  await assert.rejects(installAegis({ platform: "plan9", packagePath: "p", configPath: "c", env }), /Unsupported platform/);
});

test("Linux uses dpkg only when a dependency is missing", async () => {
  const checked = [];
  const missingNft = fakeSpawn();
  await installAegis({ platform: "linux", packagePath: "/tmp/aegis.deb", configPath: "/tmp/install.json", spawn: missingNft.spawn,
    exists: (file) => { checked.push(file); return file !== "/usr/sbin/nft"; } });
  assert.deepEqual(checked, ["/usr/sbin/nft"]);
  assert.deepEqual(missingNft.calls.map((call) => [call.command, call.args[0]]), [["sudo", "dpkg"], ["/usr/bin/aegis", "install"]]);

  // A failed unpack never falls through to starting Aegis.
  const failedCopy = fakeSpawn({ "bash -c": 1 });
  await assert.rejects(
    installAegis({ platform: "linux", packagePath: "/tmp/aegis.deb", configPath: "/tmp/install.json", spawn: failedCopy.spawn, exists: () => true, mkdir: () => {} }),
    /bash -c exited with status 1/,
  );
  assert.deepEqual(failedCopy.calls.map((call) => call.command), ["bash"]);
});

test("Linux skips APT on successful direct installation and never starts Aegis after failed dependency repair", async () => {
  const direct = fakeSpawn();
  await installAegis({ platform: "linux", packagePath: "/tmp/aegis package.deb", configPath: "/tmp/install.json", spawn: direct.spawn, exists: () => false });
  assert.deepEqual(direct.calls.map((call) => [call.command, ...call.args]), [
    ["sudo", "dpkg", "--install", "/tmp/aegis package.deb"],
    ["/usr/bin/aegis", "install", "--config", "/tmp/install.json"],
  ]);

  const broken = fakeSpawn({ "sudo dpkg": 1, "sudo apt-get": 3 });
  const delays = [];
  await assert.rejects(
    installAegis({ platform: "linux", packagePath: "/tmp/aegis.deb", configPath: "/tmp/install.json", spawn: broken.spawn, exists: () => false, sleep: async (delay) => delays.push(delay) }),
    /sudo apt-get exited with status 1/,
  );
  assert.deepEqual(broken.calls.map((call) => [call.command, call.args[0]]), [
    ["sudo", "dpkg"], ["sudo", "apt-get"], ["sudo", "apt-get"], ["sudo", "apt-get"],
  ]);
  assert.deepEqual(delays, [1000, 2000]);
});

test("downloadAndVerify verifies Ed25519 SHA256SUMS.sig without invoking gh", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const asset = "aegis-1.2.3-linux-amd64.deb";
  const digest = crypto.createHash("sha256").update("artifact").digest("hex");
  const sums = `${digest}  ${asset}\n`;
  const sig = crypto.sign(null, Buffer.from(sums, "utf8"), privateKey).toString("base64");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-download-sig-"));
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/next?channel=regular&verify=ed25519")) return Response.json({ tag: "v1.2.3" });
    if (url.endsWith("/regular/v1.2.3")) {
      return Response.json({
        tag: "v1.2.3",
        version: "1.2.3",
        channel: "regular",
        prerelease: false,
        source_commit: "a".repeat(40),
        assets: [{ name: asset }, { name: "SHA256SUMS" }, { name: "SHA256SUMS.sig" }],
      });
    }
    if (url.endsWith(`/${asset}`)) return new Response("artifact");
    if (url.endsWith("/SHA256SUMS")) return new Response(sums);
    if (url.endsWith("/SHA256SUMS.sig")) return new Response(`${sig}\n`);
    return new Response("missing", { status: 404 });
  };
  try {
    const result = await downloadAndVerify({
      getOidc: async (audience) => { assert.equal(audience, "https://aegis.tempoxyz.net"); return "oidc-jwt"; },
      runnerOS: "Linux",
      runnerArch: "X64",
      env: { PATH: "/usr/bin", RUNNER_TEMP: directory },
      fetcher,
      execute: () => { throw new Error("gh must not be called when SHA256SUMS.sig is present"); },
      sleep: async () => {},
      publicKeyPem,
    });
    assert.match(result.package, /aegis-1\.2\.3-linux-amd64\.deb$/);
    assert.equal(fs.readFileSync(result.package, "utf8"), "artifact");
    assert.ok(requests.every(({ options }) => options.headers["x-aegis-github-oidc-jwt"] === "oidc-jwt"));

    // A retried asset download fetches a fresh OIDC token instead of reusing a stale one.
    let tokenCounter = 0;
    let assetAttempts = 0;
    const retryTokens = [];
    await downloadAndVerify({
      getOidc: async () => `oidc-jwt-${++tokenCounter}`,
      runnerOS: "Linux",
      runnerArch: "X64",
      env: { PATH: "/usr/bin", RUNNER_TEMP: directory },
      fetcher: async (url, options) => {
        if (url.endsWith(`/${asset}`)) {
          retryTokens.push(options.headers["x-aegis-github-oidc-jwt"]);
          assetAttempts += 1;
          if (assetAttempts === 1) return new Response("transient", { status: 503 });
        }
        return fetcher(url, options);
      },
      execute: () => { throw new Error("gh must not be called when SHA256SUMS.sig is present"); },
      sleep: async () => {},
      publicKeyPem,
    });
    assert.deepEqual(retryTokens, ["oidc-jwt-1", "oidc-jwt-2"]);
    assert.equal(tokenCounter, 2);

    await assert.rejects(
      downloadAndVerify({
        getOidc: async () => "oidc-jwt",
        runnerOS: "Linux",
        runnerArch: "X64",
        env: { PATH: "/usr/bin", RUNNER_TEMP: directory },
        fetcher: async (url, options) => url.endsWith("/SHA256SUMS.sig") ? new Response(Buffer.alloc(64).toString("base64")) : fetcher(url, options),
        sleep: async () => {},
        publicKeyPem,
      }),
      /signature verification failed/,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("downloadAndVerify falls back to Sigstore attestation when SHA256SUMS.sig is absent", async () => {
  const asset = "aegis-1.2.3-linux-amd64.deb";
  const digest = crypto.createHash("sha256").update("artifact").digest("hex");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-download-unit-"));
  const calls = [];
  const fetcher = async (url) => {
    if (url.endsWith("/next?channel=regular&verify=ed25519")) return Response.json({ tag: "v1.2.3" });
    if (url.endsWith("/regular/v1.2.3")) {
      return Response.json({
        tag: "v1.2.3",
        version: "1.2.3",
        channel: "regular",
        prerelease: false,
        source_commit: "a".repeat(40),
        assets: [{ name: asset }, { name: "SHA256SUMS" }, { name: "provenance.sigstore.json" }],
      });
    }
    if (url.endsWith(`/${asset}`)) return new Response("artifact");
    if (url.endsWith("/SHA256SUMS")) return new Response(`${digest}  ${asset}\n`);
    if (url.endsWith("/provenance.sigstore.json")) return new Response("{}");
    return new Response("missing", { status: 404 });
  };
  const execute = (command, args, options) => {
    calls.push({ command, args, env: options.env });
    return "";
  };
  try {
    const result = await downloadAndVerify({
      token: "job-token",
      getOidc: async () => "oidc-jwt",
      runnerOS: "Linux",
      runnerArch: "X64",
      env: { PATH: "/usr/bin", RUNNER_TEMP: directory },
      pathEntries: ["/bootstrap/gh/bin"],
      fetcher,
      execute,
      sleep: async () => {},
    });
    assert.match(result.package, /aegis-1\.2\.3-linux-amd64\.deb$/);
    assert.ok(result.directory.startsWith(directory));
    assert.deepEqual(calls.map((call) => call.args[0]), ["attestation"]);
    assert.equal(calls[0].command, "gh");
    assert.equal(calls[0].env.GH_TOKEN, "job-token");
    assert.equal(calls[0].env.PATH, ["/bootstrap/gh/bin", "/usr/bin"].join(path.delimiter));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  assert.equal(ghEnvironment("t", { PATH: "/a" }).PATH, "/a");
});

test("prepareConfiguration starts the provider and writes a private configuration", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aegis-config-unit-"));
  try {
    const config = await prepareConfiguration("socket-token-" + "a".repeat(32), { env: { RUNNER_TEMP: directory }, oidc: {} });
    assert.ok(config.startsWith(directory));
    const parsed = JSON.parse(fs.readFileSync(config, "utf8"));
    assert.deepEqual(parsed.managers, MANAGERS);
    assert.match(parsed.test_token_url, /^http:\/\/127\.0\.0\.1:\d+\//);
    if (process.platform !== "win32") assert.equal(fs.statSync(config).mode & 0o777, 0o600);
    const response = await fetch(parsed.test_token_url, { method: "POST" });
    assert.equal(response.status, 200);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
