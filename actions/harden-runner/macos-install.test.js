const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const bundle = fs.readFileSync(
  path.join(__dirname, "../../vendor/step-security/harden-runner/dist/pre/index.js"),
  "utf8",
);

// Run the vendored installer and host classifier with stubbed I/O. Stop at
// checksum verification so the test never extracts or launches the installer.
const sources = [
  /^function isGHES\([^\n]+\) \{[\s\S]*?^\}/m,
  /^var install_agent_awaiter = [^\n]+\n[\s\S]*?^\};/m,
  /^function installMacosAgent\([^\n]+\) \{[\s\S]*?^\}/m,
].map((pattern) => {
  const match = bundle.match(pattern);
  assert.ok(match, `Vendored macOS installer is missing ${pattern}`);
  return match[0];
});

for (const { server, token, auth } of [
  { server: "https://github.example.com", token: "", auth: undefined },
  { server: "https://github.example.com", token: "appliance-token", auth: undefined },
  { server: "https://github.com", token: "cloud-token", auth: "token cloud-token" },
  { server: "https://company.ghe.com", token: "cloud-token", auth: "token cloud-token" },
]) {
  test(`macOS release download from ${server} with ${token ? "a" : "no"} job token`, async () => {
    const calls = [];
    const tarball = "/tmp/installer.tar.gz";
    const context = {
      URL,
      process: { env: { GITHUB_SERVER_URL: server } },
      lib_core: {
        getInput(name, options) {
          assert.notEqual(auth, undefined, "GHES must not read the job token for this download");
          assert.equal(name, "token");
          assert.equal(options.required, true);
          return token;
        },
        info() {},
        error: (error) => assert.fail(error),
      },
      external_child_process_: { execSync() {} },
      external_fs_: { writeFileSync() {} },
      chownForFolder() {},
      getRunnerUser: () => "runner",
      tool_cache: {
        async downloadTool(url, _dest, header) {
          calls.push(["download", new URL(url).hostname, header]);
          return tarball;
        },
        extractTar: () => assert.fail("must not extract an installer that failed verification"),
      },
      verifyChecksum(file, tls, variant, platform) {
        calls.push(["verify", file, tls, variant, platform]);
        return false;
      },
    };
    const install = vm.runInNewContext(`${sources.join("\n")}\ninstallMacosAgent`, context);
    assert.equal(await install("{}"), false);
    assert.deepEqual(calls, [
      ["download", "github.com", auth],
      ["verify", tarball, false, "", "darwin"],
    ]);
  });
}
