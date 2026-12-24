const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const ORIGIN = "https://aegis.tempoxyz.net";
const RELEASE_PATH = "/v1/actions/releases";
const AUDIENCE = ORIGIN;
const RELEASE_TAG = /^(?:v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?|[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12})$/;
const DOWNLOAD_ATTEMPTS = 3;
const DOWNLOAD_RETRY_DELAY_MS = 1_000;
const DOWNLOAD_JITTER_RATIO = 0.25;
const GH_API_TIMEOUT_MS = 10 * 1000;
// A healthy artifact transfer can take well over ten seconds, but a stalled
// one must not hold the job until the job's own timeout: bound each attempt
// and let the retry replace it.
const RELEASE_DOWNLOAD_TIMEOUT_MS = 120 * 1000;
const ATTESTATION_TIMEOUT_MS = 60 * 1000;
const RELEASE_SIGNING_PUBLIC_KEY = fs.readFileSync(path.join(__dirname, "release-signing-key.pem"), "utf8");

function sleep(delay) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
}

function sleepAsync(delay) {
  return new Promise((resolve) => setTimeout(resolve, delay));
}

function retrySync(operation, description, options = {}) {
  const attempts = options.attempts ?? DOWNLOAD_ATTEMPTS;
  const wait = options.sleep || sleep;
  const random = options.random || Math.random;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      console.warn(`${description} failed (attempt ${attempt}/${attempts}); retrying.`);
      wait(Math.round(DOWNLOAD_RETRY_DELAY_MS * 2 ** (attempt - 1) * (1 + DOWNLOAD_JITTER_RATIO * random())));
    }
  }
  throw lastError;
}

async function retryAsync(operation, description, options = {}) {
  const attempts = options.attempts ?? DOWNLOAD_ATTEMPTS;
  const wait = options.sleep || sleepAsync;
  const random = options.random || Math.random;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === attempts || error?.retryable === false) break;
      console.warn(`${description} failed (attempt ${attempt}/${attempts}); retrying.`);
      await wait(Math.round(DOWNLOAD_RETRY_DELAY_MS * 2 ** (attempt - 1) * (1 + DOWNLOAD_JITTER_RATIO * random())));
    }
  }
  throw lastError;
}

function runGh(args, description, options = {}) {
  const execute = options.execute || execFileSync;
  return retrySync(
    () => execute("gh", args, options.execOptions),
    description,
    options,
  );
}

function assetName(releaseVersion, runnerOS, runnerArch) {
  const operatingSystem = {
    Linux: ["linux", "deb"],
    macOS: ["macos", "tar.gz"],
    Windows: ["windows", "zip"],
  }[runnerOS];
  const architecture = { X64: "amd64", ARM64: "arm64" }[runnerArch];
  if (!operatingSystem) throw new Error(`Unsupported runner OS: ${runnerOS}`);
  if (!architecture) throw new Error(`Unsupported runner architecture: ${runnerArch}`);
  return `aegis-${releaseVersion}-${operatingSystem[0]}-${architecture}.${operatingSystem[1]}`;
}

function appendOutput(name, value, output = process.env.GITHUB_OUTPUT) {
  if (!output || /[\r\n]/.test(value)) throw new Error(`Invalid ${name} output`);
  fs.appendFileSync(output, `${name}=${value}\n`);
}

function expectedDigest(sums, asset) {
  const matches = sums
    .split(/\r?\n/)
    .map((line) => /^([0-9a-f]{64})  ([^/\\]+)$/.exec(line))
    .filter((match) => match && match[2] === asset);
  if (matches.length !== 1) throw new Error(`SHA256SUMS has no unique entry for ${asset}`);
  return matches[0][1];
}

function verifyChecksumsSignature(sums, sigBase64, publicKeyPem = RELEASE_SIGNING_PUBLIC_KEY) {
  const trimmed = String(sigBase64).trim();
  if (!trimmed || !/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) {
    throw new Error("SHA256SUMS.sig is not valid base64");
  }
  const signature = Buffer.from(trimmed, "base64");
  if (signature.length !== 64) {
    throw new Error(`SHA256SUMS.sig has invalid Ed25519 signature length: ${signature.length}`);
  }
  const data = Buffer.isBuffer(sums) ? sums : Buffer.from(sums, "utf8");
  if (!crypto.verify(null, data, publicKeyPem, signature)) {
    throw new Error("SHA256SUMS signature verification failed");
  }
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

// The environment for every `gh` call: the optional token, and any PATH
// entries the GitHub CLI bootstrap published for later steps, which this
// process would not otherwise see.
function ghEnvironment(token, env = process.env, pathEntries = []) {
  return {
    ...env,
    ...(token ? { GH_TOKEN: token } : {}),
    PATH: [...pathEntries, env.PATH || ""].filter(Boolean).join(path.delimiter),
  };
}

async function fetchOidcToken(env = process.env, { fetcher = fetch, audience = AUDIENCE } = {}) {
  const requestURL = env.ACTIONS_ID_TOKEN_REQUEST_URL || "";
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || "";
  if (!requestURL || !requestToken) {
    const error = new Error("GitHub Actions OIDC credentials are missing");
    error.retryable = false;
    throw error;
  }
  const url = new URL(requestURL);
  if (url.protocol !== "https:") throw new Error("GitHub Actions OIDC URL must use HTTPS");
  url.searchParams.set("audience", audience);
  const response = await fetcher(url.toString(), {
    headers: { Authorization: `Bearer ${requestToken}`, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(GH_API_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`GitHub Actions OIDC request returned HTTP ${response.status}`);
  }
  const body = await response.json();
  if (typeof body?.value !== "string" || !body.value) {
    throw new Error("GitHub Actions OIDC response did not contain a token");
  }
  return body.value;
}

async function serverRequest(url, getOidc, { fetcher = fetch, timeout = GH_API_TIMEOUT_MS, fresh = false } = {}) {
  const token = await getOidc(AUDIENCE, { fresh });
  const response = await fetcher(url, {
    headers: { "x-aegis-github-oidc-jwt": token },
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const error = new Error(`Aegis release server returned HTTP ${response.status} for ${new URL(url).pathname}`);
    if (response.status === 401 || response.status === 403) error.retryable = false;
    throw error;
  }
  return response;
}

function validateReleaseMetadata(metadata, tag) {
  if (!metadata || metadata.tag !== tag || metadata.channel !== "regular" || metadata.prerelease !== false ||
      typeof metadata.version !== "string" || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(metadata.version) ||
      !/^[0-9a-f]{40}$/.test(metadata.source_commit)) {
    throw new Error("Aegis release server returned invalid release metadata");
  }
  if (tag !== `v${metadata.version}`) {
    throw new Error("Aegis release version does not match its tag");
  }
  return metadata;
}

function hasChecksumSignature(metadata) {
  return Array.isArray(metadata?.assets) && metadata.assets.some((item) => item?.name === "SHA256SUMS.sig");
}

async function downloadAssetFile(url, destination, getOidc, options) {
  const response = await serverRequest(url, getOidc, {
    fetcher: options.fetcher,
    timeout: RELEASE_DOWNLOAD_TIMEOUT_MS,
    fresh: options.fresh,
  });
  if (!response.body) throw new Error(`Aegis release asset ${path.basename(destination)} has no body`);
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(destination));
}

// Downloads the latest stable Aegis release from the release server and
// verifies it against SHA256SUMS and either its Ed25519 signature
// (SHA256SUMS.sig) or Sigstore provenance (provenance.sigstore.json).
async function downloadAndVerify({
  token = "",
  getOidc,
  runnerOS,
  runnerArch,
  env = process.env,
  pathEntries = [],
  fetcher = fetch,
  execute,
  sleep: wait,
  publicKeyPem = RELEASE_SIGNING_PUBLIC_KEY,
  origin = ORIGIN,
} = {}) {
  const acquireOidc = getOidc || ((audience) => retryAsync(
    () => fetchOidcToken(env, { fetcher, audience }),
    "GitHub Actions OIDC request",
    { sleep: wait },
  ));
  let cachedOidc;
  const oidcProvider = async (audience, { fresh = false } = {}) => {
    if (fresh || !cachedOidc) cachedOidc = await acquireOidc(audience);
    return cachedOidc;
  };

  const nextResponse = await retryAsync(
    (attempt) => serverRequest(`${origin}${RELEASE_PATH}/next?channel=regular&verify=ed25519`, oidcProvider, { fetcher, fresh: attempt > 1 }),
    "Aegis latest release lookup",
    { sleep: wait },
  );
  const latest = await nextResponse.json();
  const tag = latest?.tag;
  if (typeof tag !== "string" || !RELEASE_TAG.test(tag) || !/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Aegis release server returned an invalid latest stable tag: ${tag}`);
  }

  const metadataResponse = await retryAsync(
    (attempt) => serverRequest(`${origin}${RELEASE_PATH}/regular/${encodeURIComponent(tag)}`, oidcProvider, { fetcher, fresh: attempt > 1 }),
    "Aegis release lookup",
    { sleep: wait },
  );
  const metadata = validateReleaseMetadata(await metadataResponse.json(), tag);
  const asset = assetName(metadata.version, runnerOS, runnerArch);
  const useSignature = hasChecksumSignature(metadata);
  const verificationAsset = useSignature ? "SHA256SUMS.sig" : "provenance.sigstore.json";

  const directory = fs.mkdtempSync(path.join(env.RUNNER_TEMP || os.tmpdir(), "aegis-release-"));
  const downloads = [asset, "SHA256SUMS", verificationAsset].map((name) => {
    const url = `${origin}${RELEASE_PATH}/regular/${encodeURIComponent(tag)}/assets/${encodeURIComponent(name)}`;
    return retryAsync(
      (attempt) => downloadAssetFile(url, path.join(directory, name), oidcProvider, { fetcher, fresh: attempt > 1 }),
      `Aegis release asset ${name}`,
      { sleep: wait },
    );
  });
  const settled = await Promise.allSettled(downloads);
  for (const outcome of settled) {
    if (outcome.status === "rejected") throw outcome.reason;
  }

  const artifact = path.join(directory, asset);
  const sumsBytes = fs.readFileSync(path.join(directory, "SHA256SUMS"));
  const expected = expectedDigest(sumsBytes.toString("utf8"), asset);
  assert.equal(sha256(artifact), expected, `${asset} does not match SHA256SUMS`);

  if (useSignature) {
    const sigBase64 = fs.readFileSync(path.join(directory, "SHA256SUMS.sig"), "utf8");
    verifyChecksumsSignature(sumsBytes, sigBase64, publicKeyPem);
  } else {
    const bundle = path.join(directory, "provenance.sigstore.json");
    runGh([
      "attestation", "verify", artifact,
      "--repo", "tempoxyz/aegis",
      "--bundle", bundle,
      "--signer-workflow", "tempoxyz/aegis/.github/workflows/release.yml",
      "--source-digest", metadata.source_commit,
      "--source-ref", "refs/heads/main",
      "--deny-self-hosted-runners",
    ], "Aegis provenance verification", {
      execute,
      sleep: wait,
      execOptions: { stdio: "inherit", timeout: ATTESTATION_TIMEOUT_MS, env: ghEnvironment(token, env, pathEntries) },
    });
  }

  return { package: artifact, directory };
}

async function main() {
  const result = await downloadAndVerify({
    token: process.env.GH_TOKEN || "",
    runnerOS: process.env.RUNNER_OPERATING_SYSTEM,
    runnerArch: process.env.RUNNER_ARCHITECTURE,
  });
  appendOutput("package", result.package);
  appendOutput("directory", result.directory);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  ATTESTATION_TIMEOUT_MS,
  AUDIENCE,
  DOWNLOAD_JITTER_RATIO,
  GH_API_TIMEOUT_MS,
  ORIGIN,
  RELEASE_DOWNLOAD_TIMEOUT_MS,
  RELEASE_SIGNING_PUBLIC_KEY,
  assetName,
  downloadAndVerify,
  expectedDigest,
  ghEnvironment,
  hasChecksumSignature,
  retryAsync,
  retrySync,
  runGh,
  verifyChecksumsSignature,
};
