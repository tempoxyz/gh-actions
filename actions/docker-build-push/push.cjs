const { execFile } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const GRACE_PERIOD_MS = 10 * 60 * 1000;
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

function parseRegistries(hosts) {
  const unique = [...new Set(hosts.map((host) => String(host || "").trim()).filter(Boolean))];
  for (const host of unique) {
    if (!REGISTRY_HOST_PATTERN.test(host)) throw new Error(`Invalid registry host: ${host}`);
  }
  return unique;
}

// Reads the tags to push, by repository. A full reference keeps its own
// repository, since docker-metadata-tags can name several, and adds its
// registry to the targets. A bare tag belongs to the image input.
function parseTargets({ image, rawTags, includeShaTag, shortSha }) {
  const primary = splitImageReference(image);
  const tags = new Map();
  const hosts = [primary.registry];
  const add = (repository, tag, line) => {
    if (!REPO_PATH_PATTERN.test(repository)) throw new Error(`Invalid repository path: ${repository}`);
    if (!TAG_PATTERN.test(tag)) throw new Error(`Invalid image tag: ${line}`);
    if (!tags.has(repository)) tags.set(repository, new Set());
    tags.get(repository).add(tag);
  };
  if (includeShaTag) {
    if (!shortSha) throw new Error("short SHA is required when include-sha-tag is true");
    add(primary.repository, `sha-${shortSha}`);
  }
  for (const raw of String(rawTags || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const reference = line.split("@")[0];
    const colon = reference.lastIndexOf(":");
    if (colon === -1 && !reference.includes("/")) {
      add(primary.repository, reference, line);
      continue;
    }
    if (colon <= reference.lastIndexOf("/")) throw new Error(`Image reference has no tag: ${line}`);
    const { registry, repository } = splitImageReference(reference.slice(0, colon));
    add(repository, reference.slice(colon + 1), line);
    if (!hosts.includes(registry)) hosts.push(registry);
  }
  if (tags.size === 0) throw new Error("At least one tag is required to push");
  return {
    hosts,
    images: [...tags].flatMap(([repository, names]) =>
      [...names].map((tag) => `${repository}:${tag}`),
    ),
  };
}

// Workflow commands end at a newline, so escape a message that may hold one.
function escapeCommand(message) {
  return message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function readOciDigest(layoutDir) {
  const index = JSON.parse(readFileSync(join(layoutDir, "index.json"), "utf8"));
  const digest = index?.manifests?.[0]?.digest;
  if (typeof digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
    throw new Error("OCI layout index.json did not contain a valid manifest digest");
  }
  return digest;
}

async function pushToRegistry({ registry, images, source, chunks, runner, signal }) {
  const regctl = (args) => runner("regctl", args, { maxBuffer: 10 * 1024 * 1024, signal });
  if (chunks) {
    await regctl([
      "registry",
      "set",
      registry,
      "--blob-chunk",
      String(chunks.size),
      "--blob-max",
      String(chunks.max),
      "--skip-check",
    ]);
  }
  for (const image of images) {
    await regctl(["image", "copy", "--referrers", source, `${registry}/${image}`]);
  }
}

async function pushAll(
  env = process.env,
  runner = execFileAsync,
  log = console.log,
  gracePeriodMs = GRACE_PERIOD_MS,
) {
  const { hosts, images } = parseTargets({
    image: env.IMAGE,
    rawTags: env.INPUT_TAGS,
    includeShaTag: env.INCLUDE_SHA_TAG === "true",
    shortSha: env.SHORT_SHA,
  });
  const cloudflareRegistry = (env.CLOUDFLARE_REGISTRY ?? "dkr.tempoxyz.org").trim();
  const registries = parseRegistries([
    ...hosts,
    env.DOCKERHUB_REGISTRY ?? "docker.io",
    cloudflareRegistry,
    ...String(env.ADDITIONAL_REGISTRIES || "").split(/\r?\n|,/),
  ]);

  const size = Number(env.CLOUDFLARE_BLOB_CHUNK || "52428800");
  const max = Number(env.CLOUDFLARE_BLOB_MAX || "52428800");
  if (!Number.isInteger(size) || size < 5_242_880) {
    throw new Error("cloudflare-blob-chunk must be an integer >= 5242880 (5 MiB)");
  }
  if (!Number.isInteger(max) || max < -1) {
    throw new Error("cloudflare-blob-max must be -1 or a non-negative integer");
  }

  const layoutDir = env.OCI_LAYOUT_DIR;
  if (!layoutDir) throw new Error("OCI_LAYOUT_DIR is required");
  const digest = readOciDigest(layoutDir);
  // Buildx names no reference in the layout, so only the digest finds the image.
  const source = `ocidir://${layoutDir}@${digest}`;

  log(`Pushing ${images.join(", ")} in parallel to: ${registries.join(", ")}`);

  // A registry that hangs must not hold up a job whose image is already
  // published, so the first success starts a deadline for the others.
  const deadline = new AbortController();
  let timer;
  const succeeded = [];
  const failed = [];
  await Promise.all(
    registries.map(async (registry) => {
      try {
        await pushToRegistry({
          registry,
          images,
          source,
          chunks: registry === cloudflareRegistry ? { size, max } : undefined,
          runner,
          signal: deadline.signal,
        });
        succeeded.push(registry);
        timer ??= setTimeout(() => deadline.abort(), gracePeriodMs);
      } catch (error) {
        const detail = deadline.signal.aborted
          ? `no answer ${Math.round(gracePeriodMs / 60_000)} minutes after another registry finished`
          : // regctl logs to stderr too, and ends with the error itself.
            error.stderr?.trim().split("\n").at(-1) || error.message;
        failed.push({ registry, detail });
      }
    }),
  );
  clearTimeout(timer);

  if (env.GITHUB_OUTPUT) {
    appendFileSync(
      env.GITHUB_OUTPUT,
      `digest=${digest}\n` +
        `pushed-registries=${succeeded.join(",")}\n` +
        `failed-registries=${failed.map((f) => f.registry).join(",")}\n`,
    );
  }

  const summary = failed.map((f) => `${f.registry}: ${f.detail}`).join("; ");
  if (succeeded.length === 0) throw new Error(`All target registries failed (${summary})`);
  if (failed.length > 0) {
    const message = `Failed to push to ${failed.map((f) => f.registry).join(", ")} (${summary}); succeeded on ${succeeded.join(", ")}.`;
    log(`::warning title=Registry push degraded::${escapeCommand(message)}`);
  } else {
    log(`Pushed ${digest} to all registries: ${succeeded.join(", ")}`);
  }
  return { digest, succeeded, failed };
}

if (require.main === module) {
  pushAll().catch((error) => {
    console.error(`::error title=Registry push failed::${escapeCommand(error.message)}`);
    process.exitCode = 1;
  });
}

module.exports = {
  parseRegistries,
  parseTargets,
  pushAll,
  readOciDigest,
  splitImageReference,
};
