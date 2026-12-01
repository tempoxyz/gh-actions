import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, applyPackageTransforms, applySecurityPatches, collectNestedUses, globToRegExp, matchesAny, rewriteUsesText, compareVersions, normalizeCommitDate, updateReadmeText, README_BEGIN, README_END } from "./lib.mjs";
import { runInNewContext } from "node:vm";

test("vendored setup-uv BalancedPool preserves TLS callbacks and connectors", () => {
  const bundle = readFileSync(join(ROOT, "vendor/astral-sh/setup-uv/dist/setup/index.cjs"), "utf8");
  const section = bundle.split('// node_modules/undici/lib/dispatcher/balanced-pool.js')[1];
  assert.ok(section);
  const constructor = section.slice(section.indexOf("constructor(upstreams"), section.indexOf("      addUpstream(upstream)"));
  const symbols = Object.fromEntries([...constructor.matchAll(/\[(k\w+)\]/g)].map((match) => [match[1], Symbol(match[1])]));
  const Pool = runInNewContext(`(class extends PoolBase { ${constructor} _updateBalancedPoolStats() {} })`, {
    ...symbols,
    PoolBase: class {},
    defaultFactory() {},
    InvalidArgumentError: Error,
    util7: { deepClone: (value) => JSON.parse(JSON.stringify(value)) },
  });
  const callback = () => new Error("rejected");
  const connector = () => {};
  const connect = { checkServerIdentity: callback };
  const tls = { checkServerIdentity: callback };
  const pool = new Pool([], { connect, tls, maxWeightPerServer: 200 });
  const options = pool[symbols.kOptions];
  assert.equal(options.connect.checkServerIdentity, callback);
  assert.equal(options.tls.checkServerIdentity, callback);
  assert.notEqual(options.connect, connect);
  assert.notEqual(options.tls, tls);
  assert.equal(options.maxWeightPerServer, 200);
  assert.equal(new Pool([], { connect: connector })[symbols.kOptions].connect, connector);
});

test("security patches apply deterministically and fail when upstream no longer matches", () => {
  const dir = mkdtempSync(join(tmpdir(), "vendor-security-patch-"));
  try {
    mkdirSync(join(dir, "vendor/patches"), { recursive: true });
    const dest = join(dir, "action");
    mkdirSync(dest);
    writeFileSync(join(dest, "index.js"), "vulnerable\n");
    writeFileSync(join(dir, "vendor/patches/fix.patch"), "--- a/index.js\n+++ b/index.js\n@@ -1 +1 @@\n-vulnerable\n+fixed\n");
    const entry = { security_patches: ["vendor/patches/fix.patch"] };
    assert.deepEqual(applySecurityPatches(dest, entry, dir), entry.security_patches);
    assert.equal(readFileSync(join(dest, "index.js"), "utf8"), "fixed\n");
    assert.throws(() => applySecurityPatches(dest, entry, dir), /no longer applies[\s\S]*failed/);
    assert.deepEqual(applySecurityPatches(dest, {}, dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("commit timestamps are stable across Git UTC formats and preserve non-UTC offsets", () => {
  assert.equal(normalizeCommitDate("2024-02-15T00:16:04+00:00\n"), "2024-02-15T00:16:04Z");
  assert.equal(normalizeCommitDate("2024-02-15T00:16:04Z\n"), "2024-02-15T00:16:04Z");
  assert.equal(normalizeCommitDate("2024-02-15T05:46:04+05:30\n"), "2024-02-15T05:46:04+05:30");
  assert.equal(normalizeCommitDate("2024-02-14T16:16:04-08:00\n"), "2024-02-14T16:16:04-08:00");
});

test("glob patterns are anchored at the tree root and match whole directories", () => {
  assert.ok(globToRegExp("src/").test("src/index.ts"));
  assert.ok(globToRegExp("src/").test("src"));
  assert.ok(!globToRegExp("src/").test("dist/src/index.js"), "not anchored at depth");
  assert.ok(globToRegExp("**/*.map").test("dist/index.js.map"));
  assert.ok(globToRegExp("**/*.map").test("index.js.map"));
  assert.ok(globToRegExp("*.png").test("logo.png"));
  assert.ok(!globToRegExp("*.png").test("dist/logo.png"), "root-only image pattern");
  assert.ok(globToRegExp("tsconfig*.json").test("tsconfig.build.json"));
  assert.ok(globToRegExp("**").test("anything/at/all"));
  assert.ok(globToRegExp(".github/").test(".github/workflows/ci.yml"));
  assert.equal(matchesAny("LICENSE.md", ["LICENSE*"]), "LICENSE*");
  assert.equal(matchesAny("dist/index.js", ["src/", "**/*.map"]), null);
});

const composite = (...steps) => ["runs:", "  using: composite", "  steps:", ...steps].join("\n");

test("nested uses: vendored refs follow the repository commit, GitHub-authored refs stay or get pinned", () => {
  const text = [
    "description: |",
    "  - uses: peter-evans/create-pull-request@v8",
    composite(
      "    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
      "    - uses: actions/cache@v4",
      "    - uses: peter-evans/create-pull-request@5f6978faf089d4d20b00c7766989d076bb2fc7f1 # v8.1.1",
      "    - uses: 'docker/login-action@v3'",
      "    - uses: './local'",
      "    - uses: '$/sub/action' # upstream self-reference",
      "    - uses: docker://alpine:3",
      "    - uses: tempoxyz/gh-actions/actions/github-sts@abc",
    ),
  ].join("\n");
  const ctx = {
    org: "tempoxyz/gh-actions",
    vendorDir: "vendor",
    name: "other-org/other-repo",
    allowedUpstreams: ["actions/", "github/"],
    vendored: new Set(["peter-evans/create-pull-request"]),
    pinNested: { "actions/cache@v4": "0123456789012345678901234567890123456789" },
  };
  const r = rewriteUsesText(text, ctx);
  assert.deepEqual(r.missing, ["docker/login-action@v3"]);
  assert.deepEqual(r.unpinned, []);
  assert.match(r.text, /uses: \$\/vendor\/peter-evans\/create-pull-request$/m);
  assert.match(r.text, /uses: peter-evans\/create-pull-request@v8$/m);
  assert.match(r.text, /uses: actions\/cache@0123456789012345678901234567890123456789 # actions\/cache@v4/);
  assert.match(r.text, /uses: actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1/);
  assert.match(r.text, /uses: '\.\/local'/);
  assert.match(r.text, /uses: '\$\/vendor\/other-org\/other-repo\/sub\/action' # upstream self-reference/);
  assert.match(r.text, /uses: docker:\/\/alpine:3/);
  const r2 = rewriteUsesText(composite("    - uses: github/codeql-action/upload-sarif@v3"), { ...ctx, pinNested: {} });
  assert.deepEqual(r2.unpinned, ["github/codeql-action/upload-sarif@v3"]);
});

test("nested explicit pins can be refreshed through manifest overrides", () => {
  const original = "1".repeat(40), updated = "2".repeat(40);
  const target = `actions/cache@${original}`;
  const ctx = { org: "tempoxyz/gh-actions", allowedUpstreams: ["actions/"], vendored: new Set(), pinNested: { [target]: updated } };
  const r = rewriteUsesText(composite(`    - uses: ${target} # old release`), ctx);
  assert.equal(r.text, composite(`    - uses: actions/cache@${updated} # ${target}`));
  assert.deepEqual(r.unpinned, []);
  assert.deepEqual(r.changes, [`${target} -> actions/cache@${updated}`]);
  const text = composite(`    - uses: ${target}`);
  assert.equal(rewriteUsesText(text, { ...ctx, pinNested: {} }).text, text);
});

test("nested uses rewrites and checks commented references in CRLF manifests", () => {
  const text = composite(
    "    - uses: dependency/vendored@v1 # release",
    "    - uses: dependency/missing@v2 # release",
    "    - uses: actions/cache@v4 # release",
    "",
  ).replace(/\n/g, "\r\n");
  const result = rewriteUsesText(text, {
    vendorDir: "vendor", allowedUpstreams: ["actions/"],
    vendored: new Set(["dependency/vendored"]), pinNested: {},
  });
  assert.match(result.text, /uses: \$\/vendor\/dependency\/vendored\r\n/);
  assert.deepEqual(result.missing, ["dependency/missing@v2"]);
  assert.deepEqual(result.unpinned, ["actions/cache@v4"]);
  assert.equal(result.text.replace(/\r\n/g, "").includes("\n"), false);
});

test("nested uses rejects step syntax it cannot rewrite", () => {
  assert.throws(
    () => rewriteUsesText(composite("    - {uses: dependency/unreviewed@v1}"), { file: "sub/action.yml" }),
    /sub\/action\.yml:4: unsupported step uses syntax/,
  );
});

test("nested dependency discovery ignores excluded fixtures and checks kept action manifests", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "vendor-nested-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "tests"));
  writeFileSync(join(dir, "tests", "action.yml"), "runs: [\n");
  writeFileSync(join(dir, "action.yml"), composite("    - uses: dependency/vendored@v1 # release").replace(/\n/g, "\r\n"));
  const manifest = { default_exclude: [] };
  const entry = { exclude: ["tests/"], keep: [] };
  assert.deepEqual(collectNestedUses(dir, entry, manifest), [
    { file: "action.yml", target: "dependency/vendored@v1" },
  ]);
  assert.throws(
    () => collectNestedUses(dir, { ...entry, keep: ["tests/"] }, manifest),
    /tests\/action\.yml: yq failed/,
  );
});

test("version comparison prefers numeric order and handles v prefixes", () => {
  assert.deepEqual(["v1.10.0", "v1.9.2", "v2", "1.9.10"].sort(compareVersions), ["v1.9.2", "1.9.10", "v1.10.0", "v2"]);
});

test("README table replaces only the marked block", () => {
  const readme = `# x\n\n${README_BEGIN}\nold\n${README_END}\n\nrest\n`;
  const out = updateReadmeText(readme, "| a |\n|---|");
  assert.equal(out, `# x\n\n${README_BEGIN}\n| a |\n|---|\n${README_END}\n\nrest\n`);
  assert.throws(() => updateReadmeText("no markers", "x"), /markers/);
});

test("package transform removes development-only dependencies", () => {
  const dir = mkdtempSync(join(tmpdir(), "vendor-package-transform-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "prebuilt-action",
        dependencies: { runtime: "1.0.0" },
        devDependencies: { eslint: "7.32.0" },
      }),
    );
    assert.deepEqual(
      applyPackageTransforms(dir, {
        name: "owner/action",
        strip_dev_dependencies: true,
      }),
      ["package.json:devDependencies"],
    );
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "package.json"))), {
      name: "prebuilt-action",
      dependencies: { runtime: "1.0.0" },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
