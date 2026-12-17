const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const { GHES_ORG_ID, ORGS, SERVICES, callerOrgAllowed, requireCallerOrg } = require("./caller-org.cjs");

const github = (ownerId) => ({ GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY_OWNER: "someone", GITHUB_REPOSITORY_OWNER_ID: ownerId });
const ghes = (ownerId) => ({ GITHUB_SERVER_URL: "https://gh.tehq.net", GITHUB_REPOSITORY_OWNER_ID: ownerId });
const FORK_OWNER_ID = "123456789";

test("every service accepts tempoxyz on GitHub.com", () => {
  for (const service of Object.keys(SERVICES)) {
    assert.equal(callerOrgAllowed(service, github(ORGS.tempoxyz)), true, service);
  }
});

test("every service refuses an owner outside its allowlist", () => {
  for (const service of Object.keys(SERVICES)) {
    assert.equal(callerOrgAllowed(service, github(FORK_OWNER_ID)), false, service);
    assert.throws(() => requireCallerOrg(service, github(FORK_OWNER_ID)), /no token was requested/);
  }
});

test("open-source organizations reach only the services that list them", () => {
  for (const [service, expected] of Object.entries({
    "github-sts": true,
    "socket-sts": true,
    "step-security-sts": true,
    aegis: true,
    "cloudflare-sts": false,
    "docker-sts": false,
    "slack-notifier": false,
    "cloudflare-deploy-broker": false,
  })) {
    for (const org of ["paradigmxyz", "foundry-rs", "alloy-rs", "bluealloy", "wevm"]) {
      assert.equal(callerOrgAllowed(service, github(ORGS[org])), expected, `${service} ${org}`);
    }
  }
});

test("GitHub Enterprise Server accepts only the tempo organization", () => {
  for (const [service, { ghes: accepted }] of Object.entries(SERVICES)) {
    assert.equal(callerOrgAllowed(service, ghes(GHES_ORG_ID)), accepted, service);
    assert.equal(callerOrgAllowed(service, ghes(ORGS.tempoxyz)), false, service);
  }
});

test("a run without an owner ID is left to the service", () => {
  for (const service of Object.keys(SERVICES)) {
    assert.equal(callerOrgAllowed(service, {}), true, service);
    assert.equal(callerOrgAllowed(service, { GITHUB_REPOSITORY_OWNER_ID: "" }), true, service);
  }
});

test("an unknown service name is an error", () => {
  assert.throws(() => callerOrgAllowed("nope", github(ORGS.tempoxyz)), /unknown token service/);
});

test("notify-slack stops before requesting a token outside tempoxyz", () => {
  const script = path.join(__dirname, "notify-slack", "notify-slack.sh");
  const result = spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      ...github(FORK_OWNER_ID),
      ACTIONS_ID_TOKEN_REQUEST_URL: "https://127.0.0.1:1/token?x=1",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "unused",
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /slack-notifier does not accept workflows from someone/);
});
