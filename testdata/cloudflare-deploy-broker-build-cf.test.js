const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

// cloudflare-deploy-broker-build-cf.yml builds a cloudflare.config.ts project
// from its cf Build Output. Apart from where it gets the Worker configuration,
// its steps are cloudflare-deploy-broker-build.yml's. testdata/fixtures/
// cloudflare-cf holds a cf Build Output, the Wrangler file a project would
// write for the same Worker, and the locked @cloudflare/config the cf step
// imports; test.yml installs it.
const workflows = Object.fromEntries(["cloudflare-deploy-broker-build.yml", "cloudflare-deploy-broker-build-cf.yml"].map(name => [
  name, fs.readFileSync(path.join(__dirname, "../.github/workflows", name), "utf8").split("\n"),
]));
const WRANGLER = workflows["cloudflare-deploy-broker-build.yml"];
const CF = workflows["cloudflare-deploy-broker-build-cf.yml"];

function stepNames(lines) {
  return lines.filter(line => /^      - name: /.test(line)).map(line => line.trim().slice("- name: ".length));
}

// The lines of a step, from its "- name:" line to the next step or job.
function step(lines, name) {
  const start = lines.findIndex(line => line.trim() === `- name: ${name}`);
  assert.notEqual(start, -1, `step ${name}`);
  const indent = lines[start].indexOf("-");
  let end = start + 1;
  while (end < lines.length && (lines[end].trim() === "" || lines[end].search(/\S/) > indent)) end++;
  return lines.slice(start, end);
}

// A step's run script, dedented, or undefined for a uses step.
function script(lines, name) {
  const block = step(lines, name);
  const start = block.findIndex(line => line.trim() === "run: |");
  if (start === -1) return undefined;
  const body = block.slice(start + 1);
  const indent = body.find(line => line.trim()).search(/\S/);
  return body.map(line => line.slice(indent)).join("\n");
}

// The lines of a workflow_call input.
function input(lines, name) {
  const start = lines.findIndex(line => line === `      ${name}:`);
  assert.notEqual(start, -1, `input ${name}`);
  let end = start + 1;
  while (end < lines.length && lines[end].startsWith("        ")) end++;
  return lines.slice(start + 1, end).map(line => line.trim());
}

const STAGE_CF_STEP = "Stage cf Build Output";
const VALIDATE_STEP = "Validate build inputs";
const MODULE_STEP = "Stage and hash Worker module";
const ASSET_STEP = "Stage and hash static assets";
const CONFIGURATION_STEP = "Stage and hash Worker configuration";
// The Wrangler builder's only steps the cf builder leaves out.
const WRANGLER_ONLY = [
  "Request a Docker Hub token from Docker STS",
  "Log in to Docker Hub with the Docker STS token",
  "Build and publish Container image",
  "Build Worker module",
];
// Where the cf builder reads the configuration Stage cf Build Output wrote.
const READ_CF = 'const unstable_readConfig = ({ config }) => JSON.parse(process.getBuiltinModule("node:fs").readFileSync(config, "utf8"));';

test("the cf builder runs the Wrangler builder's steps, with Stage cf Build Output in place of Wrangler", () => {
  const expected = stepNames(WRANGLER).filter(name => !WRANGLER_ONLY.includes(name));
  expected.splice(expected.indexOf(MODULE_STEP), 0, STAGE_CF_STEP);
  assert.deepEqual(stepNames(CF), expected);
});

test("every shared step's script matches the Wrangler builder's except where it reads the configuration", () => {
  for (const name of stepNames(CF)) {
    if (name === STAGE_CF_STEP || name === VALIDATE_STEP) continue;
    const wrangler = script(WRANGLER, name);
    if (wrangler === undefined) {
      assert.deepEqual(step(CF, name), step(WRANGLER, name), name);
      continue;
    }
    const expected = wrangler
      .replace('const { unstable_readConfig } = await import("wrangler");', READ_CF)
      .replace('import { unstable_readConfig } from "wrangler";', READ_CF);
    assert.equal(script(CF, name), expected, name);
  }
  assert.doesNotMatch(CF.join("\n"), /from "wrangler"|import\("wrangler"\)|exec wrangler|inputs\.(?:wrangler|dispatch|publish|docker)/);
});

test("build-command is required and build-output-directory defaults to .cloudflare/output", () => {
  assert.deepEqual(input(CF, "build-command").filter(line => !line.startsWith("description:")), ["required: true", "type: string"]);
  assert.deepEqual(input(CF, "build-output-directory").filter(line => !line.startsWith("description:")), [
    "required: false", "type: string", 'default: ".cloudflare/output"',
  ]);
});

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cloudflare-deploy-broker-build-cf-"));
}

function validate(env) {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "app"));
  for (const file of ["package.json", "pnpm-lock.yaml"]) fs.writeFileSync(path.join(dir, "app", file), "{}\n");
  const result = spawnSync("bash", ["-c", script(CF, VALIDATE_STEP)], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      WORKING_DIRECTORY: "app",
      INSTALL_DIRECTORY: "app",
      BUILD_COMMAND: "pnpm build",
      BUILD_OUTPUT_DIRECTORY: ".cloudflare/output",
      D1_MIGRATIONS_DIRECTORY: "",
      ARTIFACT_NAME: "example",
      INSTALL_FILTER: "",
      UNATTESTED_ARTIFACT_DIRECTORY: "",
      TIMEOUT_MINUTES: "15",
      HAS_BUILD_ENVIRONMENT: "false",
      GITHUB_OUTPUT: path.join(dir, "output"),
      ...env,
    },
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

test("refuses an empty build-command and an unsafe build-output-directory", () => {
  assert.equal(validate({}).status, 0, validate({}).stderr);
  const empty = validate({ BUILD_COMMAND: "" });
  assert.notEqual(empty.status, 0);
  assert.match(empty.stderr, /build-command must write the cf Build Output/);
  for (const directory of ["../output", "out/../../x", "/abs", ""]) {
    assert.notEqual(validate({ BUILD_OUTPUT_DIRECTORY: directory }).status, 0, directory);
  }
});

const FIXTURE = path.join(__dirname, "fixtures/cloudflare-cf");
const cfTest = fs.existsSync(path.join(FIXTURE, "node_modules/@cloudflare/config")) || process.env.GITHUB_ACTIONS === "true"
  ? test
  : (name, fn) => test(name, { skip: "run npm ci --ignore-scripts in testdata/fixtures/cloudflare-cf" }, fn);

// Copies the fixture and runs the named steps of a builder in it, in order,
// with the environment both builders give these steps. The Wrangler builder
// gets a stand-in for unstable_readConfig; the cf builder has no Wrangler.
function run(lines, names, { edit = () => {}, buildOutput = "build-output" } = {}) {
  const dir = tempDir();
  const work = path.join(dir, "work");
  fs.cpSync(FIXTURE, work, { recursive: true });
  const cf = lines === CF;
  if (!cf) {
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
    result = spawnSync("bash", ["-c", script(lines, name)], {
      cwd: work,
      encoding: "utf8",
      env: {
        ...process.env,
        WORKING_DIRECTORY: ".",
        BUILD_OUTPUT_DIRECTORY: buildOutput,
        WRANGLER_CONFIG: cf ? path.join(runner, "cloudflare-worker-config/wrangler.json") : "wrangler.json",
        WRANGLER_ENVIRONMENT: "",
        DISPATCH_NAMESPACE: "",
        D1_MIGRATIONS_DIRECTORY: "migrations",
        CONTAINER_IMAGE_REFERENCE: "",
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

cfTest("attests the same Worker configuration and static assets as the Wrangler builder with the equivalent Wrangler file", () => {
  const steps = [ASSET_STEP, CONFIGURATION_STEP];
  const wrangler = run(WRANGLER, steps);
  assert.equal(wrangler.status, 0, wrangler.stderr);
  const cf = run(CF, [STAGE_CF_STEP, ...steps]);
  assert.equal(cf.status, 0, cf.stderr);
  assert.deepEqual(Object.keys(cf.files).sort(), [
    "static-assets.json", "static-assets/index.html", "worker-configuration.json",
  ]);
  assert.deepEqual(cf.files, wrangler.files);
  assert.equal(cf.output, wrangler.output);
  // The Durable Object and assets bindings the cf step adds, which
  // cloudflare.config.ts cannot express.
  const { bindings } = JSON.parse(cf.files["worker-configuration.json"]).workerConfiguration;
  assert.deepEqual(bindings.durableObjects.map(({ binding, className }) => [binding, className]), [["COUNTER", "Counter"]]);
  assert.match(cf.files["worker-configuration.json"], /"binding":"ASSETS"/);
});

cfTest("stages the Build Output's bundle as the Worker module, typed by its manifest, without Wrangler", () => {
  const result = run(CF, [STAGE_CF_STEP, MODULE_STEP]);
  assert.equal(result.status, 0, result.stderr);
  const bundle = path.join(FIXTURE, "build-output/v1/workers/default/bundle");
  assert.equal(result.files["index.js"], fs.readFileSync(path.join(bundle, "index.js"), "utf8"));
  // greeting.md matches no default rule, so only the manifest makes it Text;
  // the source map is never uploaded.
  const modules = JSON.parse(result.files["worker-modules.json"]).modules;
  assert.deepEqual(modules.map(({ name, type }) => [name, type]), [["chunks/counter.js", "esm"], ["data/greeting.md", "text"]]);
  assert.match(result.output, /^modules-enabled=true$/m);
});

cfTest("fails clearly without a Build Output or with a module the broker does not upload", () => {
  const missing = run(CF, [STAGE_CF_STEP], { buildOutput: ".cloudflare/output" });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /the cf Build Output has no .*config\.json; build-command must write it/);
  const editWorker = (change) => (work) => {
    const file = path.join(work, "build-output/v1/workers/default/worker.config.json");
    const config = JSON.parse(fs.readFileSync(file, "utf8"));
    change(config);
    fs.writeFileSync(file, JSON.stringify(config));
  };
  const json = run(CF, [STAGE_CF_STEP], { edit: editWorker(config => { config.manifest.modules["data/words.json"] = { type: "json" }; }) });
  assert.notEqual(json.status, 0);
  assert.match(json.stderr, /cf module data\/words\.json has type json, which the deploy broker does not upload/);
  // Staging types modules by file name, so a Text greeting.md would make an
  // untyped other/greeting.md Text too.
  const bundle = (work) => path.join(work, "build-output/v1/workers/default/bundle");
  const shared = run(CF, [STAGE_CF_STEP], {
    edit: (work) => {
      fs.mkdirSync(path.join(bundle(work), "other"));
      fs.writeFileSync(path.join(bundle(work), "other/greeting.md"), "other\n");
    },
  });
  assert.notEqual(shared.status, 0);
  assert.match(shared.stderr, /cf module data\/greeting\.md shares its file name with other\/greeting\.md/);
  // Staging skips a top-level README.md as Wrangler's note.
  const readme = run(CF, [STAGE_CF_STEP], { edit: (work) => fs.writeFileSync(path.join(bundle(work), "README.md"), "# notes\n") });
  assert.notEqual(readme.status, 0);
  assert.match(readme.stderr, /the cf bundle has a top-level README\.md/);
  // The attested configuration omits secrets, so a generated binding that
  // clashes with one would otherwise pass every check.
  const secret = run(CF, [STAGE_CF_STEP], { edit: editWorker(config => { config.env.COUNTER = { type: "secret" }; }) });
  assert.notEqual(secret.status, 0);
  assert.match(secret.stderr, /Durable Object class Counter needs a binding named COUNTER, which cloudflare\.config\.ts already uses/);
});
