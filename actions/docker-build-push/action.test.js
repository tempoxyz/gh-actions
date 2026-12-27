const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const {
  extractTagNames,
  parseRegistries,
  pushAll,
  splitImageReference,
} = require("./push.cjs");

function createLayout(t, digest = "sha256:" + "a".repeat(64)) {
  const dir = mkdtempSync(join(tmpdir(), "docker-build-push-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "index.json"), JSON.stringify({ manifests: [{ digest }] }));
  const output = join(dir, "output");
  writeFileSync(output, "");
  return { dir, output, digest };
}

test("splitImageReference parses explicit and implicit registries", () => {
  assert.deepEqual(splitImageReference("docker.io/tempoxyz/app"), {
    registry: "docker.io",
    repository: "tempoxyz/app",
  });
  assert.deepEqual(splitImageReference("ghcr.io/tempoxyz/app"), {
    registry: "ghcr.io",
    repository: "tempoxyz/app",
  });
  assert.deepEqual(splitImageReference("tempoxyz/app"), {
    registry: "docker.io",
    repository: "tempoxyz/app",
  });
});

test("parseRegistries deduplicates and honors opt-outs", () => {
  assert.deepEqual(
    parseRegistries({
      primaryRegistry: "docker.io",
      dockerhubRegistry: "docker.io",
      cloudflareRegistry: "dkr.tempoxyz.org",
      additionalRegistries: "",
    }),
    ["docker.io", "dkr.tempoxyz.org"],
  );
  assert.deepEqual(
    parseRegistries({
      primaryRegistry: "ghcr.io",
      dockerhubRegistry: "docker.io",
      cloudflareRegistry: "",
      additionalRegistries: "",
    }),
    ["ghcr.io", "docker.io"],
  );
});

test("extractTagNames normalizes full refs and bare tags", () => {
  assert.deepEqual(
    extractTagNames({
      rawTags: "ghcr.io/tempoxyz/app:latest\ndocker.io/tempoxyz/app:v1.2.3\nedge",
      includeShaTag: true,
      shortSha: "abc1234",
    }),
    ["sha-abc1234", "latest", "v1.2.3", "edge"],
  );
});

test("pushAll pushes to Docker Hub and Cloudflare in parallel with chunk limits", async (t) => {
  const { dir, output, digest } = createLayout(t);
  const calls = [];
  const logs = [];
  const runner = async (bin, args) => {
    calls.push({ bin, args });
    return { stdout: "", stderr: "" };
  };

  const result = await pushAll(
    {
      IMAGE: "docker.io/tempoxyz/myapp",
      INCLUDE_SHA_TAG: "true",
      INPUT_TAGS: "docker.io/tempoxyz/myapp:latest",
      SHORT_SHA: "1234567",
      DOCKERHUB_REGISTRY: "docker.io",
      CLOUDFLARE_REGISTRY: "dkr.tempoxyz.org",
      CLOUDFLARE_BLOB_CHUNK: "52428800",
      CLOUDFLARE_BLOB_MAX: "52428800",
      OCI_LAYOUT_DIR: dir,
      GITHUB_OUTPUT: output,
    },
    runner,
    (msg) => logs.push(msg),
  );

  assert.equal(result.digest, digest);
  assert.deepEqual(result.succeeded, ["docker.io", "dkr.tempoxyz.org"]);
  assert.deepEqual(result.failed, []);

  // Verify regctl configured chunk limits for dkr.tempoxyz.org
  const setCall = calls.find((c) => c.args[0] === "registry" && c.args[1] === "set");
  assert.ok(setCall);
  assert.deepEqual(setCall.args, [
    "registry",
    "set",
    "dkr.tempoxyz.org",
    "--blob-chunk",
    "52428800",
    "--blob-max",
    "52428800",
    "--skip-check",
  ]);

  const copyDests = calls.filter((c) => c.args[0] === "image").map((c) => c.args[4]);
  assert.deepEqual(copyDests.sort(), [
    "dkr.tempoxyz.org/tempoxyz/myapp:latest",
    "dkr.tempoxyz.org/tempoxyz/myapp:sha-1234567",
    "docker.io/tempoxyz/myapp:latest",
    "docker.io/tempoxyz/myapp:sha-1234567",
  ]);

  const outputText = readFileSync(output, "utf8");
  assert.match(outputText, /pushed-registries=docker.io,dkr.tempoxyz.org/);
  assert.match(outputText, /failed-registries=$/m);
  assert.ok(!logs.some((line) => line.startsWith("::warning")));
});

test("pushAll gracefully degrades with warning when Docker Hub is unavailable", async (t) => {
  const { dir, output } = createLayout(t);
  const logs = [];
  const runner = async (_bin, args) => {
    if (args[0] === "image" && args[4].startsWith("docker.io/")) {
      const err = new Error("503 Service Unavailable");
      err.stderr = "registry-1.docker.io returned 503";
      throw err;
    }
    return { stdout: "", stderr: "" };
  };

  const result = await pushAll(
    {
      IMAGE: "docker.io/tempoxyz/myapp",
      INCLUDE_SHA_TAG: "true",
      SHORT_SHA: "abcdef0",
      DOCKERHUB_REGISTRY: "docker.io",
      CLOUDFLARE_REGISTRY: "dkr.tempoxyz.org",
      OCI_LAYOUT_DIR: dir,
      GITHUB_OUTPUT: output,
    },
    runner,
    (msg) => logs.push(msg),
  );

  assert.deepEqual(result.succeeded, ["dkr.tempoxyz.org"]);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].registry, "docker.io");
  assert.ok(logs.some((line) => line.startsWith("::warning title=Registry push degraded::")));
  const outputText = readFileSync(output, "utf8");
  assert.match(outputText, /pushed-registries=dkr.tempoxyz.org/);
  assert.match(outputText, /failed-registries=docker.io/);
});

test("pushAll fails when every target registry is unavailable", async (t) => {
  const { dir, output } = createLayout(t);
  const runner = async (_bin, args) => {
    if (args[0] === "image") throw new Error("connection refused");
    return { stdout: "", stderr: "" };
  };

  await assert.rejects(
    pushAll(
      {
        IMAGE: "docker.io/tempoxyz/myapp",
        INCLUDE_SHA_TAG: "true",
        SHORT_SHA: "abcdef0",
        DOCKERHUB_REGISTRY: "docker.io",
        CLOUDFLARE_REGISTRY: "dkr.tempoxyz.org",
        OCI_LAYOUT_DIR: dir,
        GITHUB_OUTPUT: output,
      },
      runner,
      () => {},
    ),
    /All target registries failed/,
  );
});
