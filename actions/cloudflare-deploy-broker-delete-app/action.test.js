const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");

if (process.env.MOCK_APP_DELETE === "1") {
  const client = require("../cloudflare-deploy-broker/request.cjs");
  client.request = async (url, options, payload) => {
    if (url.hostname === "oidc.example.com") {
      return { status: 200, body: JSON.stringify({ value: "test-token" }) };
    }
    console.log(payload);
    return {
      status: 200,
      body: JSON.stringify({
        operationId: "example",
        workerName: "example-worker",
        deleted: Boolean(JSON.parse(payload).workerTag),
      }),
    };
  };
  const github = require("../cloudflare-deploy-broker/github.cjs");
  github.output = (name, value) => console.log(`${name}=${value}`);
} else {
  function run(inputs = {}) {
    return spawnSync(process.execPath, ["-r", __filename, path.join(__dirname, "main.cjs")], {
      encoding: "utf8",
      env: {
        MOCK_APP_DELETE: "1",
        "INPUT_DEPLOYMENT-ID": "example-worker",
        "INPUT_ACCOUNT-ID": "a".repeat(32),
        "INPUT_WORKER-NAME": "example-worker",
        GITHUB_RUN_ID: "1",
        GITHUB_SHA: "c".repeat(40),
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: "test",
        ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example.com/",
        ...inputs,
      },
    });
  }

  test("cleanup without a tag requests only Worker deletion", () => {
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout.split("\n")[0]), {
      operation: "delete-script",
      deploymentId: "example-worker",
      accountId: "a".repeat(32),
      workerName: "example-worker",
      commitSha: "c".repeat(40),
      runId: "1",
    });
    assert.match(result.stdout, /deleted=false/);
  });

  test("passes the tag and only explicitly requested teardown flags", () => {
    const tag = "d".repeat(32);
    for (const flag of ["KV", "D1"]) {
      const result = run({ "INPUT_WORKER-TAG": tag, ["INPUT_DELETE-OWNED-" + flag]: "true" });
      assert.equal(result.status, 0, result.stderr);
      const body = JSON.parse(result.stdout.split("\n")[0]);
      assert.equal(body.workerTag, tag);
      assert.equal(body.deleteOwnedKv, flag === "KV" ? true : undefined);
      assert.equal(body.deleteOwnedD1, flag === "D1" ? true : undefined);
      assert.match(result.stdout, /deleted=true/);
    }
  });

  test("rejects invalid targets and untagged teardown before sending", () => {
    for (const inputs of [
      { "INPUT_WORKER-TAG": "invalid" },
      { "INPUT_ACCOUNT-ID": "" },
      { "INPUT_WORKER-NAME": "" },
      { "INPUT_DELETE-OWNED-KV": "true" },
      { "INPUT_DELETE-OWNED-D1": "true" },
      { "INPUT_DELETE-OWNED-KV": "yes" },
    ]) {
      const result = run(inputs);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /missing or invalid|requires an immutable worker-tag/);
      assert.equal(result.stdout, "");
    }
  });
}
