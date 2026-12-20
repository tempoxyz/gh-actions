const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

// tempoxyz/cloudflare-deploy-broker's test/build-workflow*.test.ts check the
// builder's contract with the broker at the revision the broker pins. These
// tests run the steps that fetch Git LFS objects and stage static assets.
const workflow = fs.readFileSync(
  path.join(__dirname, "../.github/workflows/cloudflare-deploy-broker-build.yml"), "utf8",
);
const lines = workflow.split("\n");

// The lines of a step, from its "- name:" line to the next step or job.
function step(name) {
  const start = lines.findIndex(line => line.trim() === `- name: ${name}`);
  assert.notEqual(start, -1, `step ${name}`);
  const indent = lines[start].indexOf("-");
  let end = start + 1;
  while (end < lines.length && (lines[end].trim() === "" || lines[end].search(/\S/) > indent)) end++;
  return lines.slice(start, end);
}

// A step's run script, dedented.
function script(name) {
  const block = step(name);
  const start = block.findIndex(line => line.trim() === "run: |");
  assert.notEqual(start, -1, `run script of ${name}`);
  const body = block.slice(start + 1);
  const indent = body.find(line => line.trim()).search(/\S/);
  return body.map(line => line.slice(indent)).join("\n");
}

// The lines of a workflow_call input.
function input(name) {
  const start = lines.findIndex(line => line === `      ${name}:`);
  assert.notEqual(start, -1, `input ${name}`);
  let end = start + 1;
  while (end < lines.length && lines[end].startsWith("        ")) end++;
  return lines.slice(start + 1, end).map(line => line.trim());
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cloudflare-deploy-broker-build-"));
}

const LFS_STEP = "Fetch Git LFS objects";
const ASSET_STEP = "Stage and hash static assets";
const hasGitLfs = spawnSync("git", ["lfs", "version"]).status === 0;
// GitHub-hosted runners ship git-lfs, so only a local run may skip.
const lfsTest = hasGitLfs || process.env.GITHUB_ACTIONS === "true"
  ? test
  : (name, fn) => test(name, { skip: "git-lfs is not installed" }, fn);

test("lfs and lfs-exclude are optional inputs that default off", () => {
  assert.deepEqual(input("lfs").filter(line => !line.startsWith("description:")), [
    "required: false", "type: boolean", "default: false",
  ]);
  assert.deepEqual(input("lfs-exclude").filter(line => !line.startsWith("description:")), [
    "required: false", "type: string", 'default: ""',
  ]);
});

test("LFS objects are fetched right after checkout, before any repository code runs", () => {
  const order = lines.filter(line => /^      - (?:name|uses): /.test(line)).map(line => line.trim());
  const checkout = order.findIndex(line => line.startsWith("- uses: actions/checkout@"));
  assert.equal(order[checkout + 1], `- name: ${LFS_STEP}`);
  assert.ok(checkout + 1 < order.indexOf("- name: Prepare dependencies"));
  const block = step(LFS_STEP).map(line => line.trim());
  assert.ok(block.includes("if: ${{ inputs.lfs || inputs.lfs-exclude != '' }}"));
  assert.ok(block.includes("TOKEN: ${{ github.token }}"));
  // The token and the filters reach git lfs pull only through its environment.
  assert.doesNotMatch(script(LFS_STEP), /git (?:-c|config)\b|lfs install/);
});

// A repository with three LFS files in a file:// remote, which git-lfs serves
// without a server, and a commit to check out.
let remote;
function lfsRemote() {
  if (remote) return remote;
  const dir = tempDir();
  const env = gitEnv(dir);
  const git = (cwd, ...args) => {
    const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout;
  };
  const source = path.join(dir, "source");
  fs.mkdirSync(path.join(source, "public/videos"), { recursive: true });
  fs.mkdirSync(path.join(source, "public/models"), { recursive: true });
  git(source, "init", "-q", "-b", "main");
  git(source, "lfs", "install", "--local");
  git(source, "lfs", "track", "*.mp4", "*.glb");
  fs.writeFileSync(path.join(source, "public/videos/intro.mp4"), "intro video\n");
  fs.writeFileSync(path.join(source, "public/teaser.mp4"), "teaser video\n");
  fs.writeFileSync(path.join(source, "public/models/coin.glb"), "coin model\n");
  fs.writeFileSync(path.join(source, "public/index.html"), "<!doctype html>\n");
  // .lfsconfig cannot narrow what the step fetches.
  fs.writeFileSync(path.join(source, ".lfsconfig"), "[lfs]\n\tfetchexclude = public/models/**\n");
  git(source, "add", "-A");
  git(source, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "fixture");
  const bare = path.join(dir, "remote.git");
  git(dir, "init", "-q", "--bare", "-b", "main", bare);
  // The pre-push hook git lfs install wrote uploads the objects.
  git(source, "push", "-q", `file://${bare}`, "main");
  remote = { dir, bare };
  return remote;
}

// Git that reads no system or user configuration, so a developer's LFS
// filters cannot fetch what the step is supposed to.
function gitEnv(dir) {
  fs.writeFileSync(path.join(dir, "gitconfig"), "");
  return {
    ...process.env,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: path.join(dir, "gitconfig"),
    GIT_TERMINAL_PROMPT: "0",
  };
}

// Checks the fixture out as actions/checkout does without lfs: pointers only.
function checkout(bare = lfsRemote().bare) {
  const dir = tempDir();
  const env = gitEnv(dir);
  const work = path.join(dir, "work");
  const clone = spawnSync("git", ["clone", "-q", `file://${bare}`, work], {
    env: { ...env, GIT_LFS_SKIP_SMUDGE: "1" }, encoding: "utf8",
  });
  assert.equal(clone.status, 0, clone.stderr);
  return { work, env };
}

function fetchLfs({ cwd, env, LFS = "true", LFS_EXCLUDE = "", PATH = process.env.PATH }) {
  const runner = fs.mkdtempSync(path.join(os.tmpdir(), "runner-temp-"));
  const result = spawnSync("bash", ["-c", script(LFS_STEP)], {
    cwd,
    encoding: "utf8",
    env: { ...env, PATH, RUNNER_TEMP: runner, LFS, LFS_EXCLUDE, TOKEN: "test-token" },
  });
  return { ...result, runnerTemp: fs.readdirSync(runner) };
}

const read = (work, file) => fs.readFileSync(path.join(work, file), "utf8");
const POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n/;

lfsTest("fetches every LFS object lfs-exclude does not match and leaves no credentials or hooks", () => {
  const { work, env } = checkout();
  assert.match(read(work, "public/models/coin.glb"), POINTER);
  const before = fs.readFileSync(path.join(work, ".git/config"), "utf8");
  const result = fetchLfs({ cwd: work, env, LFS_EXCLUDE: "public/videos/**\n\n" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Fetched 2 Git LFS files/);
  assert.equal(read(work, "public/models/coin.glb"), "coin model\n");
  assert.equal(read(work, "public/teaser.mp4"), "teaser video\n");
  assert.match(read(work, "public/videos/intro.mp4"), POINTER);
  // git-lfs records only its own repository format version.
  const after = fs.readFileSync(path.join(work, ".git/config"), "utf8");
  assert.equal(after.replace(/\[lfs\]\n\trepositoryformatversion = 0\n/, ""), before);
  assert.doesNotMatch(after, /test-token|extraheader|filter|hooksPath/i);
  assert.deepEqual(fs.readdirSync(path.join(work, ".git/hooks")).filter(hook => !hook.endsWith(".sample")), []);
  assert.deepEqual(result.runnerTemp, []);
});

lfsTest("an lfs-exclude glob matches file names in any directory", () => {
  const { work, env } = checkout();
  const result = fetchLfs({ cwd: work, env, LFS_EXCLUDE: "*.mp4" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read(work, "public/models/coin.glb"), "coin model\n");
  assert.match(read(work, "public/teaser.mp4"), POINTER);
  assert.match(read(work, "public/videos/intro.mp4"), POINTER);
});

lfsTest("fails when an LFS object cannot be fetched", () => {
  const { bare } = lfsRemote();
  const missing = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lfs-remote-")), "remote.git");
  fs.cpSync(bare, missing, { recursive: true });
  const oid = createHash("sha256").update("coin model\n").digest("hex");
  fs.rmSync(path.join(missing, "lfs/objects", oid.slice(0, 2), oid.slice(2, 4), oid));
  const { work, env } = checkout(missing);
  const result = fetchLfs({ cwd: work, env, LFS_EXCLUDE: "public/videos/**" });
  assert.notEqual(result.status, 0);
  assert.match(read(work, "public/models/coin.glb"), POINTER);
});

lfsTest("fails when git lfs pull succeeds but leaves a pointer lfs-exclude does not match", () => {
  // Without the LFS filters configured, a real git lfs pull exits 0 without
  // checking anything out. This git does the same for every pull.
  const { work, env } = checkout();
  const bin = path.join(path.dirname(work), "bin");
  fs.mkdirSync(bin);
  const git = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  fs.writeFileSync(path.join(bin, "git"),
    `#!/bin/sh\nif [ "$1 $2" = "lfs pull" ]; then echo "Skipping object checkout" >&2; exit 0; fi\nexec ${git} "$@"\n`,
    { mode: 0o755 });
  const result = fetchLfs({ cwd: work, env, LFS_EXCLUDE: "public/videos/**", PATH: `${bin}:${process.env.PATH}` });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /::error::public\/models\/coin\.glb was not fetched and is still a Git LFS pointer/);
  assert.match(result.stderr, /::error::public\/teaser\.mp4 was not fetched/);
  assert.doesNotMatch(result.stderr, /intro/);
});

for (const pattern of [
  "/public/videos/**",
  "public/../secrets/**",
  "./public/videos/**",
  "public/./videos",
  "public/videos/",
  "public/{videos,audio}/**",
  "public/videos/**,public/audio/**",
  "public/[a-z]*.mp4",
  "public videos/**",
  "!public/videos/**",
  "public/videos/**\n../outside",
]) {
  test(`refuses lfs-exclude pattern ${JSON.stringify(pattern)}`, () => {
    const dir = tempDir();
    const result = fetchLfs({ cwd: dir, env: gitEnv(dir), LFS_EXCLUDE: pattern });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /::error::lfs-exclude pattern .+ must be a path or glob inside the repository/);
  });
}

test("refuses lfs-exclude without lfs", () => {
  const dir = tempDir();
  const result = fetchLfs({ cwd: dir, env: gitEnv(dir), LFS: "false", LFS_EXCLUDE: "public/videos/**" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /::error::lfs-exclude is set, but lfs is not true/);
});

test("fails clearly when git-lfs is missing", () => {
  const dir = tempDir();
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  // A git without the lfs subcommand, as on a runner without git-lfs.
  fs.writeFileSync(path.join(bin, "git"), '#!/bin/sh\nif [ "$1" = lfs ]; then echo "git: \'lfs\' is not a git command" >&2; exit 1; fi\nexit 0\n', { mode: 0o755 });
  const result = fetchLfs({ cwd: dir, env: gitEnv(dir), PATH: `${bin}:${process.env.PATH}` });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /::error::lfs is true, but git-lfs is not installed on this runner/);
});

// Runs the static asset step against a stand-in for Wrangler's
// unstable_readConfig that returns the configuration as written.
function stageAssets(files) {
  const dir = tempDir();
  const wrangler = path.join(dir, "node_modules/wrangler");
  fs.mkdirSync(wrangler, { recursive: true });
  fs.writeFileSync(path.join(wrangler, "package.json"), JSON.stringify({ name: "wrangler", type: "module", exports: "./index.js" }));
  fs.writeFileSync(path.join(wrangler, "index.js"),
    'import { readFileSync } from "node:fs";\nexport const unstable_readConfig = ({ config }) => JSON.parse(readFileSync(config, "utf8"));\n');
  fs.writeFileSync(path.join(dir, "wrangler.json"), JSON.stringify({ assets: { directory: "public", binding: "ASSETS" } }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, "public", name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (typeof content === "function") content(file);
    else fs.writeFileSync(file, content);
  }
  const runner = path.join(dir, "runner");
  fs.mkdirSync(path.join(runner, "cloudflare-worker-artifact"), { recursive: true });
  const result = spawnSync("bash", ["-c", script(ASSET_STEP)], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      WORKING_DIRECTORY: ".",
      WRANGLER_CONFIG: "wrangler.json",
      WRANGLER_ENVIRONMENT: "",
      RUNNER_TEMP: runner,
      GITHUB_OUTPUT: path.join(dir, "output"),
    },
  });
  const manifestPath = path.join(runner, "cloudflare-worker-artifact/static-assets.json");
  const text = result.status === 0 ? fs.readFileSync(manifestPath, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, text, manifest: text ? JSON.parse(text) : undefined };
}

// The broker's static asset manifest schema accepts only media types of
// this form (src/shared/static-assets.ts).
const BROKER_MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(?:; charset=utf-8)?$/;

test("stages the media types tempo.com ships", () => {
  const expected = {
    "/AGENTS.md": "text/markdown; charset=utf-8",
    "/BUILD_ID": null,
    "/brand-kit.zip": "application/zip",
    "/cdn-cgi/_next_cache/build/index.cache": null,
    "/content/flags/LICENSE.md": "text/markdown; charset=utf-8",
    "/fonts/LiberationSans-Regular.ttf": "font/ttf",
    "/fonts/OFL.txt": "text/plain; charset=utf-8",
    "/fonts/inter.woff2": "font/woff2",
    "/images/hero.avif": "image/avif",
    "/images/logo.AVIF": "image/avif",
    "/models/coin.glb": "model/gltf-binary",
    "/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap": null,
    "/pdfjs/pdf.worker.min.mjs": "text/javascript; charset=utf-8",
    "/pdfjs/wasm/openjpeg.wasm": "application/wasm",
    "/robots.txt": "text/plain; charset=utf-8",
    "/site.webmanifest": "application/manifest+json",
    "/sitemap.xml": "application/xml",
    "/skills/agents/openai.yaml": "application/yaml",
    "/skills/agents/openai.yml": "application/yaml",
    "/static/dots.worker.ts": null,
    "/videos/intro.m3u8": "application/vnd.apple.mpegurl",
    "/videos/intro.mp4": "video/mp4",
    "/videos/intro.webm": "video/webm",
    "/whitepaper.pdf": "application/pdf",
  };
  const result = stageAssets(Object.fromEntries(Object.keys(expected).map(name => [name.slice(1), name])));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(Object.fromEntries(result.manifest.files.map(file => [file.path, file.mediaType])), expected);
  for (const { mediaType } of result.manifest.files) {
    if (mediaType !== null) assert.ok(BROKER_MEDIA_TYPE.test(mediaType) && mediaType.length <= 100, mediaType);
  }
  // The broker verifies the manifest's canonical encoding and code-unit order.
  assert.equal(result.text, `${JSON.stringify(result.manifest)}\n`);
});

test("refuses a Git LFS pointer as a static asset", () => {
  const pointer = "version https://git-lfs.github.com/spec/v1\noid sha256:" + "a".repeat(64) + "\nsize 230686720\n";
  const result = stageAssets({ "index.html": "<!doctype html>\n", "videos/intro.mp4": pointer });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /static asset is a Git LFS pointer, not the file it points to: videos\/intro\.mp4/);
  // A pointer with CRLF line endings is still a pointer.
  const crlf = stageAssets({ "videos/intro.mp4": pointer.replaceAll("\n", "\r\n") });
  assert.match(crlf.stderr, /Git LFS pointer, not the file it points to: videos\/intro\.mp4/);
});

test("stages a file that only mentions an LFS pointer", () => {
  const result = stageAssets({
    "docs/lfs.md": "Pointers start with:\nversion https://git-lfs.github.com/spec/v1\n",
    // git-lfs never reads a file of 1 KiB or more as a pointer.
    "data/large.txt": "version https://git-lfs.github.com/spec/v1\n" + "x".repeat(1024),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.manifest.files.map(file => file.path), ["/data/large.txt", "/docs/lfs.md"]);
});

// Hard links to one sparse file of zeros stand in for large assets without
// writing them to disk.
function largeAssets(count, size) {
  const files = {};
  let first;
  for (let index = 0; index < count; index++) {
    files[`chunk-${String(index).padStart(2, "0")}.bin`] = file => {
      if (first === undefined) {
        fs.writeFileSync(file, "");
        fs.truncateSync(file, size);
        first = file;
      } else {
        fs.linkSync(first, file);
      }
    };
  }
  return files;
}

test("stages more than 256 MiB of assets, up to 1 GiB", () => {
  const result = stageAssets(largeAssets(12, 24 * 1024 * 1024));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.manifest.files.reduce((total, file) => total + file.size, 0), 288 * 1024 * 1024);
});

test("refuses more than 1 GiB of assets", () => {
  const result = stageAssets(largeAssets(43, 24 * 1024 * 1024));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /static asset directory exceeds broker limits/);
});

test("keeps the 25 MiB per-file limit", () => {
  const result = stageAssets(largeAssets(1, 25 * 1024 * 1024 + 1));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /static asset has an invalid size: chunk-00\.bin/);
});

const VALIDATE_STEP = "Validate build inputs";
const PUBLISH_STEP = "Build and publish Container image";
const CONFIGURATION_STEP = "Stage and hash Worker configuration";
const BUILD_APPLICATION_STEP = "Build application";
const WORKERS_AI_STS_STEP = "Request a Workers AI token from Cloudflare STS";

test("Workers AI STS is opt-in and runs immediately before the application build", () => {
  const order = lines.filter(line => /^      - name: /.test(line)).map(line => line.trim());
  assert.equal(order[order.indexOf(`- name: ${BUILD_APPLICATION_STEP}`) - 1], `- name: ${WORKERS_AI_STS_STEP}`);
  assert.ok(step(WORKERS_AI_STS_STEP).some(line => line.trim() === "if: ${{ inputs.workers-ai-sts-policy != '' }}"));
});

test("Workers AI STS credentials reach the build command alongside caller settings", () => {
  const env = {
    ...process.env,
    BUILD_COMMAND: 'printf "%s\\n" "$CLOUDFLARE_ACCOUNT_ID" "$CLOUDFLARE_API_TOKEN" "$VITE_TEST" "${WORKERS_AI_STS_TOKEN-unset}"',
    BUILD_ENVIRONMENT: "VITE_TEST=public",
    WORKERS_AI_STS_ACCOUNT_ID: "account-id",
    WORKERS_AI_STS_TOKEN: "test-token",
  };
  const result = spawnSync("bash", ["-c", script(BUILD_APPLICATION_STEP)], { env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /account-id\ntest-token\npublic\nunset\n$/);
});

test("caller settings cannot override the Workers AI STS token", () => {
  const env = {
    ...process.env,
    BUILD_COMMAND: "exit 0",
    BUILD_ENVIRONMENT: "CLOUDFLARE_API_TOKEN=override",
    WORKERS_AI_STS_ACCOUNT_ID: "account-id",
    WORKERS_AI_STS_TOKEN: "test-token",
  };
  const result = spawnSync("bash", ["-c", script(BUILD_APPLICATION_STEP)], { env, encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /build-environment sets CLOUDFLARE_API_TOKEN twice/);
});

test("timeout-minutes is an optional input that keeps the 15-minute default", () => {
  assert.deepEqual(input("timeout-minutes").filter(line => !line.startsWith("description:")), [
    "required: false", "type: number", "default: 15",
  ]);
  assert.ok(lines.includes("    timeout-minutes: ${{ inputs.timeout-minutes }}"));
});

// Runs the input validation step in a minimal pnpm project. A published image
// gets a DOCKER_STS_POLICY unless one is given; null leaves it unset, as a
// caller that never sets the input does.
function validateInputs({
  TIMEOUT_MINUTES,
  PUBLISH_CONTAINER_IMAGE = "true",
  DOCKER_STS_POLICY = PUBLISH_CONTAINER_IMAGE === "true" ? "publish-prover" : undefined,
  CONFIG_TOOL = "wrangler",
  BUILD_COMMAND = "",
  WRANGLER_ENVIRONMENT = "",
  DISPATCH_NAMESPACE = "",
}) {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "app"));
  for (const file of ["wrangler.toml", "package.json", "pnpm-lock.yaml"]) {
    fs.writeFileSync(path.join(dir, "app", file), "{}\n");
  }
  const output = path.join(dir, "github-output");
  const { DOCKER_STS_POLICY: _unset, ...inherited } = process.env;
  const result = spawnSync("bash", ["-c", script(VALIDATE_STEP)], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...inherited,
      WORKING_DIRECTORY: "app",
      INSTALL_DIRECTORY: "app",
      BUILD_COMMAND,
      CONFIG_TOOL,
      BUILD_OUTPUT_DIRECTORY: ".cloudflare/output",
      WRANGLER_CONFIG: "wrangler.toml",
      WRANGLER_ENVIRONMENT,
      DISPATCH_NAMESPACE,
      D1_MIGRATIONS_DIRECTORY: "",
      PUBLISH_CONTAINER_IMAGE,
      ...(DOCKER_STS_POLICY == null ? {} : { DOCKER_STS_POLICY }),
      ARTIFACT_NAME: "example",
      INSTALL_FILTER: "",
      UNATTESTED_ARTIFACT_DIRECTORY: "",
      TIMEOUT_MINUTES,
      HAS_BUILD_ENVIRONMENT: "false",
      GITHUB_OUTPUT: output,
    },
  });
  return { ...result, output: fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "" };
}

const STS_STEP = "Request a Docker Hub token from Docker STS";
const STS_LOGIN_STEP = "Log in to Docker Hub with the Docker STS token";
const trimmed = name => step(name).map(line => line.trim());

test("docker-sts-policy is an optional input that defaults off", () => {
  assert.deepEqual(input("docker-sts-policy").filter(line => !line.startsWith("description:")), [
    "required: false", "type: string", "default: \"\"",
  ]);
});

test("a published image needs docker-sts-policy", () => {
  const sts = validateInputs({ TIMEOUT_MINUTES: "120", DOCKER_STS_POLICY: "publish-prover" });
  assert.equal(sts.status, 0, sts.stderr);
  // The token's lifetime is fixed, so there is no lifetime to pass on.
  assert.equal(sts.output, "package-manager=pnpm\n");
  const noImage = validateInputs({ TIMEOUT_MINUTES: "60", PUBLISH_CONTAINER_IMAGE: "false" });
  assert.equal(noImage.status, 0, noImage.stderr);
  assert.equal(noImage.output, "package-manager=pnpm\n");
  for (const DOCKER_STS_POLICY of ["", null]) {
    const result = validateInputs({ TIMEOUT_MINUTES: "15", DOCKER_STS_POLICY });
    assert.notEqual(result.status, 0, String(DOCKER_STS_POLICY));
    assert.match(result.stderr, /publish-container-image needs docker-sts-policy/);
  }
});

test("refuses docker-sts-policy without an image to publish, or with a malformed name", () => {
  const noImage = validateInputs({ TIMEOUT_MINUTES: "15", PUBLISH_CONTAINER_IMAGE: "false", DOCKER_STS_POLICY: "publish-prover" });
  assert.notEqual(noImage.status, 0);
  assert.match(noImage.stderr, /docker-sts-policy is set, but publish-container-image is not true/);
  for (const policy of ["Publish", "-publish", "publish prover", "publish/prover", "a".repeat(65), "publish\nprover"]) {
    const result = validateInputs({ TIMEOUT_MINUTES: "15", DOCKER_STS_POLICY: policy });
    assert.notEqual(result.status, 0, policy);
    assert.match(result.stderr, /docker-sts-policy must be a Docker STS policy name/, policy);
  }
});

test("the build job may request OIDC tokens", () => {
  const job = lines.indexOf("  build:");
  const permissions = lines.indexOf("    permissions:", job);
  const steps = lines.indexOf("    steps:", job);
  assert.ok(job !== -1 && permissions > job && permissions < steps);
  assert.ok(lines.slice(permissions, steps).includes("      id-token: write"));
});

test("Docker STS issues the token after build-command, right before the image build and push", () => {
  const order = [STS_STEP, STS_LOGIN_STEP, PUBLISH_STEP].map(name => STEP_NAMES.indexOf(name));
  assert.ok(STEP_NAMES.indexOf("Build application") < order[0], "after build-command");
  assert.deepEqual(order, [order[0], order[0] + 1, order[0] + 2]);
  const sts = trimmed(STS_STEP);
  assert.ok(sts.includes("uses: $/actions/docker-sts"));
  assert.ok(sts.includes("id: docker-sts"));
  assert.ok(sts.includes("policy: ${{ inputs.docker-sts-policy }}"));
  assert.ok(sts.includes("ttl: 60m"));
  const login = trimmed(STS_LOGIN_STEP);
  assert.ok(login.includes("uses: $/vendor/docker/login-action"));
  assert.ok(login.includes("username: tempoxyz"));
  assert.ok(login.includes("password: ${{ steps.docker-sts.outputs.token }}"));
  const stsOnly = "${{ !inputs.check-only && inputs.publish-container-image && inputs.docker-sts-policy != '' }}";
  assert.equal(stepIf(STS_STEP), stsOnly);
  assert.equal(stepIf(STS_LOGIN_STEP), stsOnly);
  // Docker STS is the only Docker Hub login.
  assert.deepEqual(STEP_NAMES.filter(name => name.startsWith("Log in to Docker Hub")), [STS_LOGIN_STEP]);
});

// Runs the image step's docker call with a stand-in spawnSync, from the
// deadline to the error checks that follow it.
function dockerBuild(env, result) {
  const body = script(PUBLISH_STEP).split("\n");
  const start = body.indexOf("const stsMinutes = 55;");
  const end = body.indexOf("if (build.error) throw build.error;");
  assert.ok(start !== -1 && end > start, "docker call in the image step");
  const calls = [];
  const run = new Function(
    "process", "spawnSync", "dockerfile", "metadata", "repository", "tag", "buildArgs", "context",
    `${body.slice(start, end + 1).join("\n")}\nreturn build;`,
  );
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    return result;
  };
  try {
    run({ env }, spawn, "/work/Dockerfile", "/tmp/metadata.json", "docker.io/tempoxyz/example", "sha-1", [], "/work");
    return { calls };
  } catch (error) {
    return { calls, error };
  }
}

test("a Docker STS build and push stop after 55 of the token's 60 minutes", () => {
  const ok = { status: 0 };
  const sts = dockerBuild({}, ok);
  assert.equal(sts.error, undefined);
  assert.equal(sts.calls.length, 1);
  assert.equal(sts.calls[0].options.timeout, 55 * 60_000);
  assert.ok(sts.calls[0].args.includes("--push"));
  const timedOut = { status: null, signal: "SIGTERM", error: Object.assign(new Error("spawnSync docker ETIMEDOUT"), { code: "ETIMEDOUT" }) };
  const late = dockerBuild({}, timedOut);
  assert.match(late.error.message, /did not finish within 55 minutes of the Docker STS token request, and the token lasts 60 minutes/);
});

test("refuses a timeout outside 1 to 120 whole minutes", () => {
  for (const minutes of ["0", "121", "1.5", "", "15; true"]) {
    const result = validateInputs({ TIMEOUT_MINUTES: minutes });
    assert.notEqual(result.status, 0, minutes);
    assert.match(result.stderr, /timeout-minutes must be a whole number of minutes from 1 to 120/);
  }
});

// The Container sizing check, which both the image build and the attested
// configuration run. The steps import Wrangler, so the broker's builder
// contract tests run them whole; this runs the check alone.
function sizingSource(name) {
  const body = script(name).split("\n");
  const start = body.findIndex(line => line.startsWith("// The broker deploys a published image"));
  const fn = body.indexOf("function containerSizing(container) {");
  assert.ok(start !== -1 && fn > start, `Container sizing check in ${name}`);
  const end = body.indexOf("}", fn);
  return body.slice(start, end + 1).join("\n");
}

test("the image build and the attested configuration check Container sizing alike", () => {
  assert.equal(sizingSource(PUBLISH_STEP), sizingSource(CONFIGURATION_STEP));
  // The image build checks before it builds anything.
  const publish = script(PUBLISH_STEP);
  assert.ok(publish.indexOf("containerSizing(container);") < publish.indexOf('"buildx", "build"'));
});

function containerSizing(value) {
  return new Function(
    "invariant",
    "isRecord",
    `${sizingSource(CONFIGURATION_STEP)}\nreturn containerSizing;`,
  )(
    (condition, message) => { if (!condition) throw new Error(message); },
    candidate => candidate !== null && typeof candidate === "object" && !Array.isArray(candidate),
  )(value);
}

// A Container as Wrangler's unstable_readConfig returns it.
function container(sizing) {
  return {
    class_name: "ExampleContainer",
    image: "/work/Dockerfile",
    name: "example-container",
    image_build_context: "/work",
    ...sizing,
  };
}

test("attests every named instance type with up to 100 instances", () => {
  for (const [instanceType, maxInstances] of [
    ["lite", 1], ["basic", 2], ["standard-1", 5], ["standard-2", 10], ["standard-3", 20], ["standard-4", 100],
  ]) {
    assert.deepEqual(
      containerSizing(container({ instance_type: instanceType, max_instances: maxInstances, image_vars: { A: "b" } })),
      { instanceType, maxInstances },
    );
  }
});

test("refuses sizes and settings the broker would not apply", () => {
  // Wrangler parses TOML tables into objects without a prototype.
  const custom = Object.assign(Object.create(null), { vcpu: 4, memory_mib: 12288, disk_mb: 20000 });
  for (const [sizing, message] of [
    [{ instance_type: "dev", max_instances: 1 }, /instance_type dev is deprecated; use lite/],
    [{ instance_type: "standard", max_instances: 1 }, /instance_type standard is deprecated; use standard-1/],
    [{ instance_type: custom, max_instances: 1 }, /uses a custom instance type, which the deploy broker does not support/],
    [{ instance_type: "toString", max_instances: 1 }, /must set instance_type to one of lite, basic/],
    [{ max_instances: 1 }, /must set instance_type to one of lite, basic, standard-1, standard-2, standard-3, standard-4/],
    [{ instance_type: "lite" }, /must set max_instances to an integer from 1 to 100/],
    [{ instance_type: "lite", max_instances: 0 }, /must set max_instances to an integer from 1 to 100/],
    [{ instance_type: "standard-4", max_instances: 101 }, /must set max_instances to an integer from 1 to 100/],
    [{ instance_type: "lite", max_instances: 1.5 }, /must set max_instances to an integer from 1 to 100/],
    [{ instance_type: "lite", max_instances: "20" }, /must set max_instances to an integer from 1 to 100/],
    [{ instance_type: "lite", max_instances: 1, instances: 1 }, /sets instances, which the deploy broker does not apply/],
    [{ instance_type: "lite", max_instances: 1, scheduling_policy: "durable_object" }, /sets scheduling_policy/],
    [{ instance_type: "lite", max_instances: 1, rollout_step_percentage: [10, 100] }, /sets rollout_step_percentage/],
    [{ instance_type: "lite", max_instances: 1, ssh: { enabled: true } }, /sets ssh/],
    [{ instance_type: "lite", max_instances: 1, constraints: { regions: ["WNAM"] } }, /sets constraints/],
  ]) {
    assert.throws(() => containerSizing(container(sizing)), message, JSON.stringify(sizing));
  }
  // An option Wrangler leaves undefined is unset.
  assert.deepEqual(
    containerSizing(container({ instance_type: "lite", max_instances: 1, ssh: undefined })),
    { instanceType: "lite", maxInstances: 1 },
  );
});

// check-only runs every check and then stops without attesting, publishing or
// uploading anything a deploy could use.
const STEP_NAMES = lines.filter(line => /^      - name: /.test(line)).map(line => line.trim().slice("- name: ".length));
function stepIf(name) {
  const line = step(name).find(entry => /^\s+if: /.test(entry));
  return line === undefined ? undefined : line.trim().slice("if: ".length);
}

test("check-only is an optional input that defaults off", () => {
  assert.deepEqual(input("check-only").filter(line => !line.startsWith("description:")), [
    "required: false", "type: boolean", "default: false",
  ]);
});

test("check-only skips every step that attests, logs in to Docker Hub or uploads", () => {
  const gated = STEP_NAMES.filter(name => {
    const block = step(name).join("\n");
    return /uses: actions\/(?:attest|upload-artifact)@/.test(block)
      || /Sigstore bundle|Summarize attestations|Docker Hub/.test(name);
  });
  assert.ok(gated.length >= 14, gated.join(", "));
  for (const name of gated) {
    const condition = stepIf(name);
    assert.ok(
      condition === "${{ !inputs.check-only }}" || condition?.startsWith("${{ !inputs.check-only && "),
      `${name} runs in check-only: ${condition}`,
    );
  }
  // Every check before them still runs.
  for (const name of [VALIDATE_STEP, "Build Worker module", "Stage and hash Worker module", ASSET_STEP, CONFIGURATION_STEP, "Stage and hash D1 migrations"]) {
    assert.ok(!(stepIf(name) ?? "").includes("check-only"), name);
  }
});

test("check-only runs every Container check and stops before the image build", () => {
  assert.ok(step(PUBLISH_STEP).map(line => line.trim()).includes("CHECK_ONLY: ${{ inputs.check-only }}"));
  const body = script(PUBLISH_STEP);
  const stop = body.indexOf('if (process.env.CHECK_ONLY === "true") process.exit(0);');
  assert.notEqual(stop, -1);
  for (const check of ["containerSizing(container);", '"Container image must be a Dockerfile"', '"Container image build arguments are invalid"']) {
    assert.ok(body.indexOf(check) !== -1 && body.indexOf(check) < stop, check);
  }
  assert.ok(stop < body.indexOf('"buildx", "build"'));
  assert.ok(stop < body.indexOf("GITHUB_OUTPUT"));
});

function checkUnattested(files) {
  const dir = tempDir();
  if (files !== null) {
    fs.mkdirSync(path.join(dir, "app", "dist"), { recursive: true });
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(dir, "app", "dist", file)), { recursive: true });
      fs.writeFileSync(path.join(dir, "app", "dist", file), "x");
    }
  }
  return spawnSync("bash", ["-c", script("Check unattested build by-products")], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, WORKING_DIRECTORY: "app", UNATTESTED_ARTIFACT_DIRECTORY: "dist" },
  });
}

test("check-only fails where the unattested upload would find no file", () => {
  assert.equal(stepIf("Check unattested build by-products"), "${{ inputs.check-only && inputs.unattested-artifact-directory != '' }}");
  for (const files of [null, [], [".hidden"], [".maps/index.js.map"]]) {
    const result = checkUnattested(files);
    assert.notEqual(result.status, 0, JSON.stringify(files));
    assert.match(result.stderr, /unattested-artifact-directory dist has no file to upload/);
  }
  for (const files of [["index.js.map"], [".hidden", "maps/index.js.map"]]) {
    const result = checkUnattested(files);
    assert.equal(result.status, 0, `${JSON.stringify(files)}: ${result.stderr}`);
  }
});

test("check-only summarizes the digests it computed", () => {
  assert.equal(stepIf("Summarize check"), "${{ inputs.check-only }}");
  const dir = tempDir();
  const summary = path.join(dir, "summary.md");
  const digest = character => character.repeat(64);
  const result = spawnSync("bash", ["-c", script("Summarize check")], {
    encoding: "utf8",
    env: {
      ...process.env,
      MODULE_DIGEST: digest("a"),
      CONFIGURATION_DIGEST: digest("b"),
      MIGRATION_DIGEST: "",
      ASSET_DIGEST: digest("c"),
      MODULES_DIGEST: "",
      GITHUB_STEP_SUMMARY: summary,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const rows = fs.readFileSync(summary, "utf8").split("\n").filter(line => line.startsWith("| <code>"));
  assert.deepEqual(rows, [
    `| <code>index.js</code> | <code>sha256:${digest("a")}</code> |`,
    `| <code>worker-configuration.json</code> | <code>sha256:${digest("b")}</code> |`,
    `| <code>static-assets.json</code> | <code>sha256:${digest("c")}</code> |`,
  ]);
});

// Runs the Worker configuration step against a stand-in for Wrangler's
// unstable_readConfig that returns the configuration as written.
function stageConfiguration(overrides = {}, dispatchNamespace = "") {
  const dir = tempDir();
  const wrangler = path.join(dir, "node_modules/wrangler");
  fs.mkdirSync(wrangler, { recursive: true });
  fs.writeFileSync(path.join(wrangler, "package.json"), JSON.stringify({ name: "wrangler", type: "module", exports: "./index.js" }));
  fs.writeFileSync(path.join(wrangler, "index.js"),
    'import { readFileSync } from "node:fs";\nexport const unstable_readConfig = ({ config }) => JSON.parse(readFileSync(config, "utf8"));\n');
  const config = {
    name: "example-worker",
    account_id: "0".repeat(32),
    workers_dev: false,
    preview_urls: false,
    compatibility_date: "2026-01-01",
    ...overrides,
  };
  fs.writeFileSync(path.join(dir, "wrangler.json"), JSON.stringify(config));
  const runner = path.join(dir, "runner");
  fs.mkdirSync(path.join(runner, "cloudflare-worker-artifact"), { recursive: true });
  const outputPath = path.join(dir, "output");
  const result = spawnSync("bash", ["-c", script(CONFIGURATION_STEP)], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      WORKING_DIRECTORY: ".",
      D1_MIGRATIONS_DIRECTORY: "",
      WRANGLER_CONFIG: "wrangler.json",
      WRANGLER_ENVIRONMENT: "",
      DISPATCH_NAMESPACE: dispatchNamespace,
      CONTAINER_IMAGE_REFERENCE: "",
      RUNNER_TEMP: runner,
      GITHUB_OUTPUT: outputPath,
    },
  });
  const manifestPath = path.join(runner, "cloudflare-worker-artifact/worker-configuration.json");
  const text = result.status === 0 ? fs.readFileSync(manifestPath, "utf8") : "";
  const output = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, text, output, manifest: text ? JSON.parse(text) : undefined };
}

test("attests artifacts bindings sorted by binding name", () => {
  const maxNamespace = "a" + "b".repeat(62);
  const result = stageConfiguration({
    vpc_services: [{ binding: "INTERNAL_API", service_id: "01960000-0000-7000-8000-000000000001" }],
    artifacts: [
      { binding: "SECOND_ARTIFACTS", namespace: maxNamespace },
      { binding: "FIRST_ARTIFACTS", namespace: "slate.apps_01-prd" },
      { binding: "MIN_ARTIFACTS", namespace: "ab" },
    ],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.manifest.workerConfiguration.bindings.artifacts, [
    { binding: "FIRST_ARTIFACTS", namespace: "slate.apps_01-prd" },
    { binding: "MIN_ARTIFACTS", namespace: "ab" },
    { binding: "SECOND_ARTIFACTS", namespace: maxNamespace },
  ]);
  const keys = Object.keys(result.manifest.workerConfiguration.bindings);
  assert.equal(keys[keys.indexOf("vpcServices") + 1], "artifacts");
  assert.equal(keys[keys.indexOf("artifacts") + 1], "browser");
  assert.equal(result.text, `${JSON.stringify(result.manifest)}\n`);
});

test("omits artifacts from the attested manifest when undeclared or empty", () => {
  const unset = stageConfiguration();
  assert.equal(unset.status, 0, unset.stderr);
  assert.equal("artifacts" in unset.manifest.workerConfiguration.bindings, false);

  const empty = stageConfiguration({ artifacts: [] });
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal("artifacts" in empty.manifest.workerConfiguration.bindings, false);
  assert.equal(empty.text, unset.text);
  assert.equal(empty.output, unset.output);
});

test("rejects invalid artifacts namespaces, remote mode, unknown options, and duplicates", () => {
  for (const namespace of ["", "a", "a".repeat(64), "-leading", ".leading", "_leading", "has/slash", "has space", 123, undefined]) {
    const result = stageConfiguration({ artifacts: [{ binding: "ARTIFACTS", namespace }] });
    assert.notEqual(result.status, 0, String(namespace));
    assert.match(result.stderr, /Artifacts requires an explicit namespace/);
  }
  for (const entry of [
    { binding: "ARTIFACTS", namespace: "slate-apps", remote: true },
    { binding: "ARTIFACTS", namespace: "slate-apps", remote: false },
    { binding: "ARTIFACTS", namespace: "slate-apps", extra: "unsupported" },
  ]) {
    const result = stageConfiguration({ artifacts: [entry] });
    assert.notEqual(result.status, 0, JSON.stringify(entry));
    assert.match(result.stderr, /binding uses unsupported options; accepts only binding, namespace/);
  }
  const badBinding = stageConfiguration({ artifacts: [{ binding: "artifacts", namespace: "slate-apps" }] });
  assert.notEqual(badBinding.status, 0);
  assert.match(badBinding.stderr, /invalid binding name/);

  const duplicateSelf = stageConfiguration({
    artifacts: [
      { binding: "ARTIFACTS", namespace: "ns-one" },
      { binding: "ARTIFACTS", namespace: "ns-two" },
    ],
  });
  assert.notEqual(duplicateSelf.status, 0);
  assert.match(duplicateSelf.stderr, /Worker binding names must be unique across binding types/);

  const duplicateCross = stageConfiguration({
    vars: { ARTIFACTS: "value" },
    artifacts: [{ binding: "ARTIFACTS", namespace: "ns-one" }],
  });
  assert.notEqual(duplicateCross.status, 0);
  assert.match(duplicateCross.stderr, /Worker binding names must be unique across binding types/);

  const tooMany = stageConfiguration({
    artifacts: Array.from({ length: 11 }, (_, i) => ({ binding: `ARTIFACTS_${i}`, namespace: `ns-${i}` })),
  });
  assert.notEqual(tooMany.status, 0);
  assert.match(tooMany.stderr, /at most ten bindings of each type are supported/);
});

test("attests OIDC token bindings with their exact audiences and algorithms in binding order", () => {
  const first = { binding: "FIRST_TOKEN", audience: "https://api.example.com", alg: "RS256" };
  const second = { binding: "SECOND_TOKEN", audience: "another.example.com", alg: "RS256" };
  const result = stageConfiguration({
    oidc_tokens: [second, first],
    artifacts: [{ binding: "ARTIFACTS", namespace: "example" }],
  });
  assert.equal(result.status, 0, result.stderr);
  const bindings = result.manifest.workerConfiguration.bindings;
  assert.deepEqual(bindings.oidcTokens, [first, second]);
  const keys = Object.keys(bindings);
  assert.equal(keys[keys.indexOf("oidcTokens") + 1], "artifacts");
  assert.equal(result.text, `${JSON.stringify(result.manifest)}\n`);
});

test("omits absent or empty OIDC tokens without changing the manifest digest", () => {
  const unset = stageConfiguration();
  const empty = stageConfiguration({ oidc_tokens: [] });
  assert.equal(unset.status, 0, unset.stderr);
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal("oidcTokens" in unset.manifest.workerConfiguration.bindings, false);
  assert.equal(empty.text, unset.text);
  assert.equal(empty.output, unset.output);
});

test("rejects malformed OIDC tokens, duplicate names, preview URLs and dispatch scripts", () => {
  const token = { binding: "API_TOKEN", audience: "api.example.com", alg: "RS256" };
  for (const invalid of [
    { alg: undefined }, { alg: "ES256" }, { audience: "" }, { audience: "two words" },
    { audience: "a".repeat(2049) }, { remote: true },
  ]) {
    const result = stageConfiguration({ oidc_tokens: [{ ...token, ...invalid }] });
    assert.notEqual(result.status, 0, JSON.stringify(invalid));
    assert.match(result.stderr, /OIDC tokens require|binding uses unsupported options/);
  }
  const config = { oidc_tokens: [token] };
  const duplicate = stageConfiguration({ ...config, vars: { API_TOKEN: "example" } });
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /binding names must be unique/);
  for (const result of [
    stageConfiguration({ ...config, preview_urls: true }),
    stageConfiguration(config, "example"),
  ]) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /OIDC tokens require a service Worker without preview URLs/);
  }
});

// config-tool cf: testdata/fixtures/cloudflare-cf holds a cf Build Output, the
// Wrangler file a project would write for the same Worker, and the locked
// @cloudflare/config the cf steps import. test.yml installs it; a local run
// without `npm ci --ignore-scripts` in that directory skips these tests.
const RESOLVE_CF_STEP = "Resolve cf Worker configuration";
const BUILD_MODULE_STEP = "Build Worker module";
const MODULE_STEP = "Stage and hash Worker module";
const CF_FIXTURE = path.join(__dirname, "fixtures/cloudflare-cf");
const cfTest = fs.existsSync(path.join(CF_FIXTURE, "node_modules/@cloudflare/config")) || process.env.GITHUB_ACTIONS === "true"
  ? test
  : (name, fn) => test(name, { skip: "run npm ci --ignore-scripts in testdata/fixtures/cloudflare-cf" }, fn);

test("config-tool defaults to wrangler and build-output-directory to .cloudflare/output", () => {
  assert.deepEqual(input("config-tool").filter(line => !line.startsWith("description:")), [
    "required: false", "type: string", 'default: "wrangler"',
  ]);
  assert.deepEqual(input("build-output-directory").filter(line => !line.startsWith("description:")), [
    "required: false", "type: string", 'default: ".cloudflare/output"',
  ]);
  assert.ok(step(RESOLVE_CF_STEP).map(line => line.trim()).includes("if: ${{ inputs.config-tool == 'cf' }}"));
});

test("config-tool cf needs build-command and refuses Wrangler-only inputs", () => {
  const cf = { TIMEOUT_MINUTES: "15", PUBLISH_CONTAINER_IMAGE: "false", CONFIG_TOOL: "cf", BUILD_COMMAND: "pnpm build" };
  const accepted = validateInputs(cf);
  assert.equal(accepted.status, 0, accepted.stderr);
  for (const refused of [
    { BUILD_COMMAND: "" },
    { WRANGLER_ENVIRONMENT: "production" },
    { DISPATCH_NAMESPACE: "tenants" },
    { PUBLISH_CONTAINER_IMAGE: "true" },
  ]) {
    const result = validateInputs({ ...cf, ...refused });
    assert.notEqual(result.status, 0, JSON.stringify(refused));
    assert.match(result.stderr, /config-tool cf needs build-command and supports neither/);
  }
  const unknown = validateInputs({ ...cf, CONFIG_TOOL: "cloudflare" });
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /config-tool must be wrangler or cf/);
});

// Copies the fixture and runs the named steps in it, in order, as the job
// would with config-tool tool. Wrangler mode gets the stand-in for
// unstable_readConfig; cf mode has no Wrangler at all.
function runCfFixture(tool, names, { edit = () => {}, buildOutput = "build-output" } = {}) {
  const dir = tempDir();
  const work = path.join(dir, "work");
  fs.cpSync(CF_FIXTURE, work, { recursive: true });
  if (tool === "wrangler") {
    const wrangler = path.join(work, "node_modules/wrangler");
    fs.mkdirSync(wrangler, { recursive: true });
    fs.writeFileSync(path.join(wrangler, "package.json"), JSON.stringify({ name: "wrangler", type: "module", exports: "./index.js" }));
    fs.writeFileSync(path.join(wrangler, "index.js"),
      'import { readFileSync } from "node:fs";\nexport const unstable_readConfig = ({ config }) => JSON.parse(readFileSync(config, "utf8"));\n');
  }
  edit(work);
  const runner = path.join(dir, "runner");
  fs.mkdirSync(path.join(runner, "cloudflare-worker-artifact"), { recursive: true });
  const outputPath = path.join(dir, "output");
  let result;
  for (const name of names) {
    result = spawnSync("bash", ["-c", script(name)], {
      cwd: work,
      encoding: "utf8",
      env: {
        ...process.env,
        WORKING_DIRECTORY: ".",
        CONFIG_TOOL: tool,
        BUILD_OUTPUT_DIRECTORY: buildOutput,
        WRANGLER_CONFIG: "wrangler.json",
        WRANGLER_ENVIRONMENT: "",
        DISPATCH_NAMESPACE: "",
        D1_MIGRATIONS_DIRECTORY: "migrations",
        CONTAINER_IMAGE_REFERENCE: "",
        PACKAGE_MANAGER: "npm",
        RUNNER_TEMP: runner,
        GITHUB_OUTPUT: outputPath,
      },
    });
    if (result.status !== 0) break;
  }
  const artifact = path.join(runner, "cloudflare-worker-artifact");
  const files = {};
  (function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file);
      else files[path.relative(artifact, file)] = fs.readFileSync(file, "utf8");
    }
  })(artifact);
  const output = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, files, output };
}

cfTest("cf mode attests the same Worker configuration and static assets as the equivalent Wrangler file", () => {
  const steps = [ASSET_STEP, CONFIGURATION_STEP];
  const wrangler = runCfFixture("wrangler", steps);
  assert.equal(wrangler.status, 0, wrangler.stderr);
  const cf = runCfFixture("cf", [RESOLVE_CF_STEP, ...steps]);
  assert.equal(cf.status, 0, cf.stderr);
  assert.deepEqual(Object.keys(cf.files).sort(), [
    "static-assets.json", "static-assets/index.html", "worker-configuration.json",
  ]);
  assert.deepEqual(cf.files, wrangler.files);
  assert.equal(cf.output, wrangler.output);
  // The Durable Object binding, the assets binding and the D1 migrations
  // the cf step adds, which cloudflare.config.ts cannot express.
  const { bindings } = JSON.parse(cf.files["worker-configuration.json"]).workerConfiguration;
  assert.deepEqual(bindings.durableObjects.map(({ binding, className }) => [binding, className]), [["COUNTER", "Counter"]]);
  assert.match(cf.files["worker-configuration.json"], /"binding":"ASSETS"/);
});

cfTest("cf mode stages the Build Output's bundle as the Worker module, typed by its manifest, without Wrangler", () => {
  const result = runCfFixture("cf", [RESOLVE_CF_STEP, BUILD_MODULE_STEP, MODULE_STEP]);
  assert.equal(result.status, 0, result.stderr);
  const bundle = path.join(CF_FIXTURE, "build-output/v1/workers/default/bundle");
  assert.equal(result.files["index.js"], fs.readFileSync(path.join(bundle, "index.js"), "utf8"));
  // greeting.md matches no default rule, so only the manifest makes it Text;
  // the source map is never uploaded.
  const modules = JSON.parse(result.files["worker-modules.json"]).modules;
  assert.deepEqual(modules.map(({ name, type }) => [name, type]), [["chunks/counter.js", "esm"], ["data/greeting.md", "text"]]);
  assert.match(result.output, /^modules-enabled=true$/m);
});

cfTest("cf mode fails clearly without a Build Output or with a module the broker does not upload", () => {
  const missing = runCfFixture("cf", [RESOLVE_CF_STEP], { buildOutput: ".cloudflare/output" });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /the cf Build Output has no .*config\.json; build-command must write it/);
  const json = runCfFixture("cf", [RESOLVE_CF_STEP], {
    edit: (work) => {
      const file = path.join(work, "build-output/v1/workers/default/worker.config.json");
      const config = JSON.parse(fs.readFileSync(file, "utf8"));
      config.manifest.modules["data/words.json"] = { type: "json" };
      fs.writeFileSync(file, JSON.stringify(config));
    },
  });
  assert.notEqual(json.status, 0);
  assert.match(json.stderr, /cf module data\/words\.json has type json, which the deploy broker does not upload/);
});
