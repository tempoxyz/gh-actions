const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const {
  parseRegistries,
  parseTargets,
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
  assert.deepEqual(parseRegistries(["docker.io", "docker.io", "dkr.tempoxyz.org", ""]), [
    "docker.io",
    "dkr.tempoxyz.org",
  ]);
  assert.deepEqual(parseRegistries(["ghcr.io", "docker.io", ""]), ["ghcr.io", "docker.io"]);
  assert.throws(() => parseRegistries(["docker.io/tempoxyz"]), /Invalid registry host/);
});

test("parseTargets sends each image to its own registry and the mirrors", () => {
  const parse = (rawTags, mirrors = ["docker.io", "dkr.tempoxyz.org"], image = "ghcr.io/tempoxyz/a") =>
    Object.fromEntries(
      parseTargets({ image, rawTags, includeShaTag: true, shortSha: "abc1234", mirrors }),
    );
  const all = ["tempoxyz/a:sha-abc1234", "tempoxyz/a:v1", "tempoxyz/a:edge", "tempoxyz/b:v1"];
  const tags = "ghcr.io/tempoxyz/a:v1\nedge\ndocker.io/tempoxyz/b:v1";
  assert.deepEqual(parse(tags), {
    "ghcr.io": all.slice(0, 3),
    "docker.io": all,
    "dkr.tempoxyz.org": all,
  });
  // Without mirrors, each image goes only where the caller said.
  assert.deepEqual(parse(tags, ["", ""]), {
    "ghcr.io": all.slice(0, 3),
    "docker.io": ["tempoxyz/b:v1"],
  });
  // Docker reads a repository without a tag as its latest tag.
  assert.ok(parse("localhost:5000/tempoxyz/app")["localhost:5000"].includes("tempoxyz/app:latest"));
  assert.throws(() => parse("bad tag"), /Invalid image tag/);
  assert.throws(
    () => parseTargets({ image: "tempoxyz/a", rawTags: "", mirrors: [] }),
    /At least one tag/,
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
      CLOUDFLARE_BLOB_CHUNK: "99614720",
      CLOUDFLARE_BLOB_MAX: "99614720",
      REQ_CONCURRENT: "6",
      OCI_LAYOUT_DIR: dir,
      GITHUB_OUTPUT: output,
    },
    runner,
    (msg) => logs.push(msg),
  );

  assert.equal(result.digest, digest);
  assert.deepEqual(result.succeeded, ["docker.io", "dkr.tempoxyz.org"]);
  assert.deepEqual(result.failed, []);

  // Verify regctl configured concurrency for all targets and chunk limits for dkr.tempoxyz.org
  const setCalls = calls.filter((c) => c.args[0] === "registry" && c.args[1] === "set");
  assert.deepEqual(
    setCalls.map((c) => c.args),
    [
      ["registry", "set", "docker.io", "--req-concurrent", "6", "--skip-check"],
      [
        "registry",
        "set",
        "dkr.tempoxyz.org",
        "--blob-chunk",
        "99614720",
        "--blob-max",
        "99614720",
        "--req-concurrent",
        "6",
        "--skip-check",
      ],
    ],
  );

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

test("pushAll copies the layout by digest", async (t) => {
  const { dir, output, digest } = createLayout(t);
  const sources = [];
  await pushAll(
    { IMAGE: "docker.io/tempoxyz/myapp", INPUT_TAGS: "v1", OCI_LAYOUT_DIR: dir, GITHUB_OUTPUT: output },
    async (_bin, args) => {
      if (args[0] === "image") sources.push(args[3]);
    },
    () => {},
  );
  assert.deepEqual([...new Set(sources)], [`ocidir://${dir}@${digest}`]);
});

test("pushAll stops waiting for a registry that hangs once another has the image", async (t) => {
  const { dir, output } = createLayout(t);
  const logs = [];
  const result = await pushAll(
    { IMAGE: "docker.io/tempoxyz/myapp", INPUT_TAGS: "v1", OCI_LAYOUT_DIR: dir, GITHUB_OUTPUT: output },
    (_bin, args, { signal }) =>
      args[0] === "image" && args[4].startsWith("docker.io/")
        ? new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new Error("aborted")));
          })
        : Promise.resolve(),
    (msg) => logs.push(msg),
    10,
  );
  assert.deepEqual(result.succeeded, ["dkr.tempoxyz.org"]);
  assert.match(logs.at(-1), /^::warning .*docker\.io: not finished/);
});

test("pushAll rejects invalid req-concurrent values", async (t) => {
  const { dir, output } = createLayout(t);
  for (const bad of ["0", "-2", "abc"]) {
    await assert.rejects(
      pushAll(
        {
          IMAGE: "docker.io/tempoxyz/myapp",
          INPUT_TAGS: "v1",
          REQ_CONCURRENT: bad,
          OCI_LAYOUT_DIR: dir,
          GITHUB_OUTPUT: output,
        },
        async () => {},
        () => {},
      ),
      /req-concurrent must be an integer >= 1/,
    );
  }
});

test("pushAll isolates registry set failures to the affected target", async (t) => {
  const { dir, output } = createLayout(t);
  const logs = [];
  const copied = [];
  const result = await pushAll(
    {
      IMAGE: "docker.io/tempoxyz/myapp",
      INPUT_TAGS: "v1",
      DOCKERHUB_REGISTRY: "docker.io",
      CLOUDFLARE_REGISTRY: "dkr.tempoxyz.org",
      OCI_LAYOUT_DIR: dir,
      GITHUB_OUTPUT: output,
    },
    async (_bin, args) => {
      if (args[0] === "registry" && args[2] === "dkr.tempoxyz.org") {
        throw Object.assign(new Error("config error"), { stderr: "invalid host setting\n" });
      }
      if (args[0] === "image") copied.push(args[4]);
      return { stdout: "", stderr: "" };
    },
    (msg) => logs.push(msg),
  );

  assert.deepEqual(result.succeeded, ["docker.io"]);
  assert.deepEqual(result.failed, [{ registry: "dkr.tempoxyz.org", detail: "invalid host setting" }]);
  assert.deepEqual(copied, ["docker.io/tempoxyz/myapp:v1"]);
  assert.ok(logs.some((line) => line.startsWith("::warning title=Registry push degraded::")));
  const outputText = readFileSync(output, "utf8");
  assert.match(outputText, /pushed-registries=docker\.io/);
  assert.match(outputText, /failed-registries=dkr\.tempoxyz\.org/);
});

test("pushAll reports regctl's final error line", async (t) => {
  const { dir, output } = createLayout(t);
  const logs = [];
  await pushAll(
    { IMAGE: "docker.io/tempoxyz/myapp", INPUT_TAGS: "v1", OCI_LAYOUT_DIR: dir, GITHUB_OUTPUT: output },
    async (_bin, args) => {
      if (args[0] === "image" && args[4].startsWith("docker.io/")) {
        throw Object.assign(new Error("failed"), { stderr: "level=WARN msg=retrying\n503 % full\n" });
      }
    },
    (msg) => logs.push(msg),
  );
  assert.match(logs.at(-1), /docker\.io: 503 %25 full\)/);
});
