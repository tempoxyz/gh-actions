const { execFile } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const REGISTRY_HOST_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/i;
const REPO_PATH_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/;
const TAG_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function splitImageReference(image) {
  const trimmed = String(image || "").trim();
  if (!trimmed) throw new Error("image input is required");
  const slash = trimmed.indexOf("/");
  if (slash === -1) {
    return { registry: "docker.io", repository: `library/${trimmed}` };
  }
  const first = trimmed.slice(0, slash);
  const rest = trimmed.slice(slash + 1);
  if (first === "localhost" || first.includes(".") || first.includes(":")) {
    return { registry: first, repository: rest };
  }
  return { registry: "docker.io", repository: trimmed };
}

function parseRegistries({
  primaryRegistry,
  dockerhubRegistry,
  cloudflareRegistry,
  additionalRegistries,
}) {
  const raw = [
    primaryRegistry,
    dockerhubRegistry,
    cloudflareRegistry,
    ...String(additionalRegistries || "")
      .split(/\r?\n|,/)
      .map((item) => item.trim())
      .filter(Boolean),
  ]
    .map((item) => String(item || "").trim())
    .filter(Boolean);

  const unique = [];
  for (const host of raw) {
    if (!REGISTRY_HOST_PATTERN.test(host)) {
      throw new Error(`Invalid registry host: ${host}`);
    }
    if (!unique.includes(host)) unique.push(host);
  }
  if (unique.length === 0) {
    throw new Error("At least one target registry is required");
  }
  return unique;
}

function extractTagNames({ rawTags, includeShaTag, shortSha }) {
  const tags = [];
  if (includeShaTag) {
    if (!shortSha) throw new Error("short SHA is required when include-sha-tag is true");
    tags.push(`sha-${shortSha}`);
  }
  for (const line of String(rawTags || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Strip digest if someone passed image:tag@sha256:... or extract suffix after last ':'
    const withoutDigest = trimmed.split("@")[0];
    const lastColon = withoutDigest.lastIndexOf(":");
    const lastSlash = withoutDigest.lastIndexOf("/");
    const tag = lastColon > lastSlash ? withoutDigest.slice(lastColon + 1) : withoutDigest;
    if (!TAG_PATTERN.test(tag)) {
      throw new Error(`Invalid image tag: ${trimmed}`);
    }
    if (!tags.includes(tag)) tags.push(tag);
  }
  if (tags.length === 0) {
    throw new Error("At least one tag is required to push");
  }
  return tags;
}

function readOciDigest(layoutDir) {
  const index = JSON.parse(readFileSync(join(layoutDir, "index.json"), "utf8"));
  const digest = index?.manifests?.[0]?.digest;
  if (typeof digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
    throw new Error("OCI layout index.json did not contain a valid manifest digest");
  }
  return digest;
}

async function runRegctl(args, runner = execFileAsync) {
  return runner("regctl", args, { maxBuffer: 10 * 1024 * 1024 });
}

async function pushToRegistry({
  registry,
  repository,
  tags,
  layoutDir,
  cloudflareRegistry,
  blobChunk,
  blobMax,
  runner,
}) {
  if (registry === cloudflareRegistry && blobChunk > 0) {
    await runRegctl(
      [
        "registry",
        "set",
        registry,
        "--blob-chunk",
        String(blobChunk),
        "--blob-max",
        String(blobMax),
        "--skip-check",
      ],
      runner,
    );
  }
  const source = `ocidir://${layoutDir}`;
  for (const tag of tags) {
    const dest = `${registry}/${repository}:${tag}`;
    await runRegctl(["image", "copy", "--referrers", source, dest], runner);
  }
  return registry;
}

async function pushAll(env = process.env, runner = execFileAsync, log = console.log) {
  const { registry: primaryRegistry, repository } = splitImageReference(env.IMAGE);
  if (!REPO_PATH_PATTERN.test(repository)) {
    throw new Error(`Invalid repository path: ${repository}`);
  }

  const cloudflareRegistry = (env.CLOUDFLARE_REGISTRY ?? "dkr.tempoxyz.org").trim();
  const dockerhubRegistry = (env.DOCKERHUB_REGISTRY ?? "docker.io").trim();
  const registries = parseRegistries({
    primaryRegistry,
    dockerhubRegistry,
    cloudflareRegistry,
    additionalRegistries: env.ADDITIONAL_REGISTRIES || "",
  });

  const tags = extractTagNames({
    rawTags: env.INPUT_TAGS || "",
    includeShaTag: env.INCLUDE_SHA_TAG === "true",
    shortSha: env.SHORT_SHA || "",
  });

  const blobChunk = Number(env.CLOUDFLARE_BLOB_CHUNK || "52428800");
  const blobMax = Number(env.CLOUDFLARE_BLOB_MAX || "52428800");
  if (!Number.isInteger(blobChunk) || blobChunk < 5_242_880) {
    throw new Error("cloudflare-blob-chunk must be an integer >= 5242880 (5 MiB)");
  }
  if (!Number.isInteger(blobMax) || blobMax < -1) {
    throw new Error("cloudflare-blob-max must be -1 or a non-negative integer");
  }

  const layoutDir = env.OCI_LAYOUT_DIR;
  if (!layoutDir) throw new Error("OCI_LAYOUT_DIR is required");
  const digest = readOciDigest(layoutDir);

  log(
    `Pushing ${repository} (${tags.join(", ")}) in parallel to: ${registries.join(", ")}`,
  );

  const settled = await Promise.allSettled(
    registries.map((registry) =>
      pushToRegistry({
        registry,
        repository,
        tags,
        layoutDir,
        cloudflareRegistry,
        blobChunk,
        blobMax,
        runner,
      }),
    ),
  );

  const succeeded = [];
  const failed = [];
  for (let i = 0; i < registries.length; i += 1) {
    const registry = registries[i];
    const outcome = settled[i];
    if (outcome.status === "fulfilled") {
      succeeded.push(registry);
    } else {
      const detail = outcome.reason?.stderr?.trim() || outcome.reason?.message || String(outcome.reason);
      failed.push({ registry, detail });
    }
  }

  if (env.GITHUB_OUTPUT) {
    appendFileSync(
      env.GITHUB_OUTPUT,
      `digest=${digest}\n` +
        `pushed-registries=${succeeded.join(",")}\n` +
        `failed-registries=${failed.map((f) => f.registry).join(",")}\n`,
    );
  }

  if (succeeded.length === 0) {
    const summary = failed.map((f) => `${f.registry}: ${f.detail}`).join("; ");
    throw new Error(`All target registries failed (${summary})`);
  }

  if (failed.length > 0) {
    const summary = failed.map((f) => `${f.registry}: ${f.detail}`).join("; ");
    log(
      `::warning title=Registry push degraded::Failed to push to ${failed.map((f) => f.registry).join(", ")} (${summary}); succeeded on ${succeeded.join(", ")}.`,
    );
  } else {
    log(`Pushed ${repository}@${digest} to all registries: ${succeeded.join(", ")}`);
  }

  return { digest, succeeded, failed };
}

if (require.main === module) {
  pushAll().catch((error) => {
    console.error(`::error title=Registry push failed::${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  extractTagNames,
  parseRegistries,
  pushAll,
  readOciDigest,
  splitImageReference,
};
