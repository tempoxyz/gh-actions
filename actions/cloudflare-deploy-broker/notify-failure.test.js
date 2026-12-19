const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const test = require("node:test");

const actions = [
  "cloudflare-deploy-broker",
  "cloudflare-deploy-broker-promote",
  "cloudflare-deploy-broker-delete-app",
  "cloudflare-deploy-broker-delete-preview",
];

function failDeploy(action, inputs = {}) {
  const tmp = mkdtempSync(path.join(tmpdir(), "broker-notify-"));
  try {
    const capture = path.join(tmp, "capture");
    writeFileSync(path.join(tmp, "bash"), [
      "#!/bin/sh",
      'printf "%s\\n" "$1" "$NOTIFY_POLICY" "$NOTIFY_CHANNEL" "$NOTIFY_TEXT" "${GITHUB_OUTPUT:-}" > "$CAPTURE"',
      "exit 1",
      "",
    ].join("\n"), { mode: 0o755 });
    const result = spawnSync(process.execPath, [path.join(__dirname, "..", action, "main.cjs")], {
      encoding: "utf8",
      env: {
        PATH: `${tmp}:${process.env.PATH}`,
        CAPTURE: capture,
        GITHUB_OUTPUT: path.join(tmp, "output"),
        GITHUB_ACTOR: "original-trigger",
        GITHUB_TRIGGERING_ACTOR: "rerun-trigger",
        GITHUB_REPOSITORY: "tempoxyz/test-repo",
        GITHUB_RUN_ID: "42",
        GITHUB_RUN_ATTEMPT: "2",
        GITHUB_SERVER_URL: "https://github.com",
        ...inputs,
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /deployment-id is missing or invalid/);
    try {
      return readFileSync(capture, "utf8").split("\n");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return [];
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("all broker actions DM the rerun trigger by default and preserve the deployment error", () => {
  for (const action of actions) {
    const metadata = readFileSync(path.join(__dirname, "..", action, "action.yml"), "utf8");
    assert.match(metadata, /notify-slack-on-failure:\n[^\n]+\n    required: false\n    default: "true"/);
    const [script, policy, channel, text, output] = failDeploy(action);
    assert.equal(path.resolve(script), path.join(__dirname, "../notify-slack/notify-slack.sh"));
    assert.equal(policy, "cloudflare-deploy-broker");
    assert.equal(channel, "github:rerun-trigger");
    assert.match(text, /failed in tempoxyz\/test-repo. <https:\/\/github.com\/tempoxyz\/test-repo\/actions\/runs\/42\/attempts\/2\|View failed run>/);
    assert.equal(output, "");
  }
});

test("skips failure notifications when opted out or the trigger is a bot", () => {
  for (const action of actions) {
    assert.deepEqual(failDeploy(action, { "INPUT_NOTIFY-SLACK-ON-FAILURE": "false" }), []);
  }
  assert.deepEqual(failDeploy(actions[0], { GITHUB_TRIGGERING_ACTOR: "dependabot[bot]" }), []);
});
