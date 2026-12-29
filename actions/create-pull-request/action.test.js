const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const NEW_SHA = "c".repeat(40);
const BRANCH_SHA = "b".repeat(40);

// The composite step's script, as GitHub Actions runs it.
function actionScript() {
  const lines = fs.readFileSync(path.join(__dirname, "action.yml"), "utf8").split("\n");
  const start = lines.findIndex((line) => line === "      run: |") + 1;
  return lines.slice(start).filter((line) => line === "" || line.startsWith("        ")).map((line) => line.slice(8)).join("\n");
}

const bashSupportsMapfile = spawnSync("bash", ["-c", "mapfile -t x < /dev/null"]).status === 0;

// Stub gh: logs every call and answers the few queries the script makes
// from the scenario's environment.
const GH_STUB = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$GH_LOG"
printf '%s\\n' "\${GH_HOST-unset} \${GH_TOKEN-unset} \${GH_ENTERPRISE_TOKEN-unset}" >> "$GH_LOG.auth"
case "$*" in
  "api repos/o/r/git/ref/heads/bot/sync --jq .object.sha") [[ -n "$STUB_BRANCH_SHA" ]] && echo "$STUB_BRANCH_SHA" || exit 1 ;;
  "api repos/o/r/git/ref/heads/"*) exit 1 ;;
  "pr list"*) echo "$STUB_PR" ;;
  "api repos/o/r/git/commits/"*" --jq .tree.sha") echo "$STUB_BRANCH_TREE" ;;
  "api graphql"*) cp "\${4}" "$GH_LOG.graphql"; echo "${NEW_SHA}" ;;
  "pr create"*) echo "https://github.com/o/r/pull/7" ;;
esac
`;

function run(t, { branchSha = "", pr = "", sameTree = false, autoMerge = "", serverUrl = "https://github.com", setup = () => {} } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "create-pr-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const repo = path.join(directory, "repo");
  const bin = path.join(directory, "bin");
  fs.mkdirSync(repo);
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "gh"), GH_STUB, { mode: 0o755 });
  const git = (...args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
  fs.writeFileSync(path.join(repo, "skill.md"), "new\n");
  setup(repo);
  const tree = sameTree ? (git("add", "-A"), git("write-tree").stdout.trim()) : "other-tree";
  git("reset", "-q");

  const log = path.join(directory, "gh.log");
  const result = spawnSync("bash", ["-c", actionScript()], {
    cwd: repo,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      GH_LOG: log,
      GH_HOST: "",
      GH_TOKEN: "token",
      GH_ENTERPRISE_TOKEN: undefined,
      GH_REPO: "o/r",
      GITHUB_SERVER_URL: serverUrl,
      BRANCH: "bot/sync",
      BASE: "main",
      COMMIT_MESSAGE: "chore: sync",
      TITLE: "chore: sync",
      BODY: "body",
      ADD_PATHS: ".",
      LABELS: "",
      AUTO_MERGE: autoMerge,
      GITHUB_RUN_ID: "11",
      GITHUB_RUN_ATTEMPT: "2",
      GITHUB_OUTPUT: path.join(directory, "output"),
      RUNNER_TEMP: directory,
      STUB_BRANCH_SHA: branchSha,
      STUB_PR: pr,
      STUB_BRANCH_TREE: tree,
    },
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [];
  const graphql = fs.existsSync(`${log}.graphql`) ? JSON.parse(fs.readFileSync(`${log}.graphql`, "utf8")) : null;
  const output = fs.existsSync(path.join(directory, "output")) ? fs.readFileSync(path.join(directory, "output"), "utf8") : "";
  const auth = fs.existsSync(`${log}.auth`) ? [...new Set(fs.readFileSync(`${log}.auth`, "utf8").trim().split("\n"))] : [];
  return { ...result, calls, auth, graphql, output };
}

test("create-pull-request scenarios", { skip: !bashSupportsMapfile && "needs bash 4+" }, async (t) => {
  await t.test("opens a PR from a new branch", (t) => {
    const result = run(t);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.graphql.variables.input.branch.branchName, "bot/sync");
    assert.ok(result.calls.some((call) => call.startsWith("api repos/o/r/git/refs -f ref=refs/heads/bot/sync")));
    assert.ok(result.calls.some((call) => call.startsWith("pr create")));
    assert.ok(!result.calls.some((call) => call.startsWith("pr merge")));
    assert.match(result.output, new RegExp(`pull-request-number=7\nhead-sha=${NEW_SHA}`));
  });

  await t.test("moves an open PR's branch in one update without resetting it", (t) => {
    const result = run(t, { branchSha: BRANCH_SHA, pr: "5" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.graphql.variables.input.branch.branchName, "bot/sync-update-11-2");
    const updates = result.calls.filter((call) => call.startsWith("api -X PATCH repos/o/r/git/refs/heads/bot/sync "));
    assert.deepEqual(updates, [`api -X PATCH repos/o/r/git/refs/heads/bot/sync -f sha=${NEW_SHA} -F force=true`]);
    assert.ok(result.calls.includes("api -X DELETE repos/o/r/git/refs/heads/bot/sync-update-11-2"));
    assert.ok(result.calls.some((call) => call.startsWith("pr edit --repo o/r 5")));
  });

  await t.test("leaves an open PR that already has the changes", (t) => {
    const result = run(t, { branchSha: BRANCH_SHA, pr: "5", sameTree: true });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.graphql, null);
    assert.ok(!result.calls.some((call) => call.includes("-X PATCH")));
    assert.match(result.output, new RegExp(`head-sha=${BRANCH_SHA}`));
  });

  await t.test("commits files larger than one argument, and never follows a staged symlink", (t) => {
    const big = "x".repeat(400 * 1024);
    const result = run(t, {
      setup: (repo) => {
        fs.writeFileSync(path.join(repo, "CHANGELOG.md"), big);
        fs.symlinkSync("/etc/hostname", path.join(repo, "leak"));
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const additions = Object.fromEntries(result.graphql.variables.input.fileChanges.additions.map((a) => [a.path, Buffer.from(a.contents, "base64").toString()]));
    assert.equal(additions["CHANGELOG.md"], big);
    assert.equal(additions.leak, "/etc/hostname");
    assert.equal(additions["skill.md"], "new\n");
  });

  for (const [name, serverUrl, auth] of [
    ["github.com", "https://github.com", "github.com token unset"],
    ["ghe.com", "https://company.ghe.com", "company.ghe.com token unset"],
    ["GitHub Enterprise Server", "https://github.example.com", "github.example.com unset token"],
  ]) {
    await t.test(`sends every call and the token to the workflow's server on ${name}`, (t) => {
      const result = run(t, { serverUrl });
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.calls.some((call) => call.startsWith("pr create")));
      assert.deepEqual(result.auth, [auth]);
    });
  }

  await t.test("enables auto-merge", (t) => {
    const result = run(t, { autoMerge: "squash" });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.calls.includes("pr merge --repo o/r 7 --auto --squash"));
  });

  await t.test("rejects an unknown auto-merge method", (t) => {
    const result = run(t, { autoMerge: "fast-forward" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /auto-merge must be merge, squash, rebase, or empty/);
    assert.deepEqual(result.calls, []);
  });
});
