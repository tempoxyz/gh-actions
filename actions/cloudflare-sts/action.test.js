const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const fs = require("node:fs");
const { ACCOUNTS } = require("./account.cjs");
const { MAX_TTL_MS, parseTtl } = require("./ttl.cjs");

test("accepts friendly TTL values up to one hour", () => {
  assert.equal(parseTtl("45s"), 45 * 1000);
  assert.equal(parseTtl("5m"), 5 * 60 * 1000);
  assert.equal(parseTtl("1h"), MAX_TTL_MS);
  assert.equal(parseTtl("60m"), MAX_TTL_MS);
  assert.equal(parseTtl("3600s"), MAX_TTL_MS);
});

test("rejects malformed, zero, and over-one-hour TTL values", () => {
  for (const value of [
    "",
    "0s",
    "1",
    "1d",
    "1.5m",
    "1m30s",
    "60M",
    "61m",
    "3601s",
  ]) {
    assert.throws(() => parseTtl(value), /ttl/);
  }
});

function run(inputs = {}, script = "main.cjs") {
  return spawnSync(process.execPath, [path.join(__dirname, script)], {
    encoding: "utf8",
    env: {
      ...process.env,
      INPUT_ACCOUNT: "prd",
      INPUT_HOST: "",
      INPUT_POLICY: "e2e",
      INPUT_TTL: "15m",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "",
      ACTIONS_ID_TOKEN_REQUEST_URL: "",
      ...inputs,
    },
  });
}

test("entrypoint fails closed without GitHub id-token permission", () => {
  const result = run();
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 1);
  assert.match(output, /id-token: write permission is required/);
});

test("entrypoint rejects a TTL longer than one hour before requesting OIDC", () => {
  const result = run({ INPUT_TTL: "61m" });
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 1);
  assert.match(output, /ttl must not exceed 1h/);
  assert.doesNotMatch(output, /id-token: write permission is required/);
});

test("entrypoint rejects unknown accounts before requesting OIDC", () => {
  const result = run({ INPUT_ACCOUNT: "production" });
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 1);
  assert.match(output, /account must be dev, prd, infra, or slate-public/);
  assert.doesNotMatch(output, /id-token: write permission is required/);
});

test("entrypoint accepts every account alias STS serves and matches action.yml", () => {
  const metadata = fs.readFileSync(path.join(__dirname, "action.yml"), "utf8");
  const expected = ["dev", "prd", "infra", "slate-public"];
  assert.deepEqual(ACCOUNTS, expected);
  assert.match(
    metadata,
    new RegExp(`Cloudflare account alias \\(${expected.slice(0, -1).join(", ")}, or ${expected[expected.length - 1]}\\)`),
  );
  for (const account of expected) {
    const result = run({ INPUT_ACCOUNT: account });
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 1);
    assert.doesNotMatch(output, /account must be/);
    assert.match(output, /id-token: write permission is required/);
  }
});

test("rejects invalid hostnames before requesting OIDC", () => {
  const { validateHost } = require("./host.cjs");
  for (const host of [
    "",
    "https://sts.example",
    "sts.example/path",
    "sts.example:443",
    "user@sts.example",
    "sts.example?query",
    "sts.example#fragment",
    "-sts.example",
    "sts..example",
    "a".repeat(64) + ".example",
    "a.".repeat(127),
  ]) {
    assert.throws(() => validateHost(host), /host must be a hostname/);
  }
  const result = run({ INPUT_HOST: "https://sts.example" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /host must be a hostname/);
});

test("post entrypoint skips cleanup when no token was minted", () => {
  const result = run({}, "post.cjs");
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 0);
  assert.match(output, /No Cloudflare API token was minted; skipping deletion/);
});

test("post entrypoint requires id-token permission for cleanup", () => {
  for (const account of ["dev", "prd", "infra", "slate-public"]) {
    const result = run(
      {
        STATE_token_id: "0123456789abcdef0123456789abcdef",
        STATE_account: account,
        STATE_identity: "e2e",
        STATE_host: "cf-sts.tempoxyz.net",
      },
      "post.cjs",
    );
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 1);
    assert.match(output, /ACTIONS_ID_TOKEN_REQUEST_TOKEN is missing/);
    assert.doesNotMatch(output, /retrying/);
  }
});

test("post entrypoint rejects an unknown stored account before cleanup", () => {
  const result = run(
    {
      STATE_token_id: "0123456789abcdef0123456789abcdef",
      STATE_account: "staging",
      STATE_identity: "e2e",
      STATE_host: "cf-sts.tempoxyz.net",
    },
    "post.cjs",
  );
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 1);
  assert.match(output, /stored Cloudflare account is invalid/);
  assert.doesNotMatch(output, /ACTIONS_ID_TOKEN_REQUEST_TOKEN is missing/);
});

// Runs an entrypoint script inside a VM with a scripted HTTPS layer: the
// status probe (main only), then the OIDC issuer, then the STS. `probe` is the
// status body the STS answers with.
async function runScript(script, {
  inputHost,
  oidcUrl = "https://oidc.example/token",
  rateLimited = false,
  probe = { status: "enabled" },
  runnerIp = "dual-stack",
  exchangeErrorCode = null,
  abortFirstExchange = false,
}) {
  const vm = require("node:vm");
  const { EventEmitter } = require("node:events");
  const host = inputHost || "cf-sts.tempoxyz.net";
  const probes = script === "main.cjs" ? 1 : 0;
  const proof = "c".repeat(64);
  const calls = [];
  const writes = [];
  const delays = [];
  const timeouts = [];
  const logs = [];
  const fakeProcess = {
    env: {
      INPUT_ACCOUNT: "dev",
      INPUT_HOST: inputHost,
      INPUT_POLICY: "e2e",
      INPUT_TTL: "15m",
      STATE_token_id: "a".repeat(32),
      STATE_account: "dev",
      STATE_identity: "e2e",
      STATE_host: host,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
      ACTIONS_ID_TOKEN_REQUEST_URL: oidcUrl,
    },
  };
  const fakeModule = { exports: {} };
  const inVm = (filename, extra = {}) => {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, filename), "utf8"), {
      require: fakeRequire,
      module,
      process: fakeProcess,
      Buffer,
      setTimeout(callback, timeoutMs) {
        timeouts.push(timeoutMs);
        return setTimeout(callback, timeoutMs);
      },
      clearTimeout,
      console: { log: (line) => logs.push(String(line)), error() {} },
      ...extra,
    });
    return module.exports;
  };
  const fakeRequire = (name) => {
    if (name === "node:fs")
      return {
        appendFileSync(file, value) {
          writes.push(value);
        },
      };
    if (name === "./retry.cjs") {
      const actual = require(name);
      return {
        ...actual,
        retry: (op, options) =>
          actual.retry(op, {
            ...options,
            now: () => 0,
            sleep: async (ms) => delays.push(ms),
          }),
      };
    }
    if (name === "./http.cjs" || name === "./status.cjs") return inVm(name);
    if (name !== "node:https") return require(name);
    let exchangeAttempts = 0;
    return {
      request(url, options, callback) {
        const parsed = new URL(String(url));
        calls.push({ url: parsed, options });
        const outbound = new EventEmitter();
        outbound.destroy = () => {};
        outbound.end = () =>
          queueMicrotask(() => {
            if (parsed.pathname === "/sts/runner-ip") {
              if (runnerIp === "ipv4-only") {
                outbound.emit("error", new Error("ENETUNREACH"));
                return;
              }
              const response = new EventEmitter();
              response.setEncoding = () => {};
              response.statusCode = runnerIp === "unsupported" ? 404 : 201;
              response.headers = {};
              callback(response);
              response.emit(
                "data",
                JSON.stringify(
                  runnerIp === "unsupported"
                    ? { message: "not found" }
                    : { proof, ip_family: 6 },
                ),
              );
              response.emit("end");
              return;
            }
            if (
              parsed.pathname === "/sts/exchange" &&
              options.method === "POST"
            ) {
              exchangeAttempts += 1;
              if (runnerIp === "ipv6-only" && options.family === 4) {
                outbound.emit(
                  "error",
                  Object.assign(new Error("connect failed"), {
                    code: exchangeErrorCode || "ENETUNREACH",
                  }),
                );
                return;
              }
              if (exchangeErrorCode && exchangeAttempts === 1) {
                outbound.emit(
                  "error",
                  Object.assign(new Error("transient socket error"), {
                    code: exchangeErrorCode,
                  }),
                );
                return;
              }
              if (abortFirstExchange && exchangeAttempts === 1) {
                const response = new EventEmitter();
                response.setEncoding = () => {};
                response.statusCode = 200;
                response.headers = {};
                callback(response);
                response.emit("aborted");
                return;
              }
            }
            const response = new EventEmitter();
            response.setEncoding = () => {};
            response.statusCode =
              rateLimited &&
              parsed.pathname === "/sts/exchange" &&
              exchangeAttempts === 1 &&
              options.method === "POST"
                ? 429
                : rateLimited &&
                    parsed.pathname === "/sts/exchange" &&
                    options.method === "DELETE" &&
                    calls.filter((c) => c.url.pathname === "/sts/exchange")
                      .length === 1
                  ? 429
                  : options.method === "DELETE"
                    ? 204
                    : 200;
            response.headers =
              response.statusCode === 429 ? { "retry-after": "30" } : {};
            callback(response);
            response.emit(
              "data",
              JSON.stringify(
                parsed.pathname === "/status"
                  ? probe
                  : parsed.pathname !== "/sts/exchange"
                    ? { value: "signed-oidc-token" }
                    : {
                        token: "cloudflare-token",
                        token_id: "a".repeat(32),
                        account_id: "b".repeat(32),
                        expires_at: "2026-09-21T12:00:00Z",
                      },
              ),
            );
            response.emit("end");
          });
        return outbound;
      },
    };
  };
  fakeRequire.main = fakeModule;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, script), "utf8"),
    {
      require: fakeRequire,
      module: fakeModule,
      process: fakeProcess,
      URL,
      Buffer,
      console: { log: (line) => logs.push(String(line)), error() {} },
    },
  );
  await new Promise((resolve) => setImmediate(resolve));
  return { host, probes, proof, calls, writes, delays, timeouts, logs, fakeProcess };
}

test("main allows token readiness beyond ten seconds without extending OIDC or status timeouts", async () => {
  const { timeouts, fakeProcess } = await runScript("main.cjs", { inputHost: "" });
  assert.equal(fakeProcess.exitCode, undefined);
  assert.deepEqual(timeouts, [10_000, 10_000, 3_000, 60_000]);
});

test("post keeps ten-second timeouts for OIDC and revocation", async () => {
  const { timeouts, fakeProcess } = await runScript("post.cjs", { inputHost: "" });
  assert.equal(fakeProcess.exitCode, undefined);
  assert.deepEqual(timeouts, [10_000, 10_000]);
});

for (const rateLimited of [false, true]) {
  for (const script of ["main.cjs", "post.cjs"]) {
    for (const inputHost of ["", "sts.dev.example.com", "sts.example.com"]) {
      test(`${script} uses the ${inputHost || "default"} host for OIDC and STS${rateLimited ? " after a 429" : ""}`, async () => {
        const { host, probes, proof, calls, writes, delays, fakeProcess } = await runScript(script, { inputHost, rateLimited });
        const runnerIpCalls = script === "main.cjs" ? 1 : 0;
        const exchangeIndex = probes + 1 + runnerIpCalls;
        assert.equal(fakeProcess.exitCode, undefined);
        assert.equal(calls.length, exchangeIndex + (rateLimited ? 2 : 1));
        assert.deepEqual(delays, rateLimited ? [30_000] : []);
        if (rateLimited) {
          assert.equal(
            calls[exchangeIndex].options.headers.Authorization,
            "Bearer signed-oidc-token",
          );
          assert.equal(
            calls[exchangeIndex + 1].options.headers.Authorization,
            calls[exchangeIndex].options.headers.Authorization,
          );
          if (script === "main.cjs") {
            assert.equal(calls[exchangeIndex + 1].options.family, 4);
            assert.equal(
              calls[exchangeIndex + 1].options.headers["x-cloudflare-sts-ip-proof"],
              proof,
            );
          }
        }
        if (script === "main.cjs") {
          assert.ok(writes.includes(`host=${host}\n`));
          // The status probe comes first: one empty POST with no assertion.
          assert.equal(calls[0].url.href, `https://${host}/status`);
          assert.equal(calls[0].options.method, "POST");
          assert.equal(calls[0].options.headers["content-length"], "0");
          assert.equal(calls[0].options.headers.Authorization, undefined);
          // Dual-stack proof arrives over IPv6 before the IPv4 exchange.
          assert.equal(calls[probes + 1].url.href, `https://${host}/sts/runner-ip`);
          assert.equal(calls[probes + 1].options.method, "POST");
          assert.equal(calls[probes + 1].options.family, 6);
          assert.equal(calls[probes + 1].options.headers["content-length"], "0");
          assert.equal(calls[exchangeIndex].options.family, 4);
          assert.equal(
            calls[exchangeIndex].options.headers["x-cloudflare-sts-ip-proof"],
            proof,
          );
        }
        assert.equal(calls[probes].url.searchParams.get("audience"), host);
        assert.equal(calls[exchangeIndex].url.origin, `https://${host}`);
        assert.equal(calls[exchangeIndex].url.pathname, "/sts/exchange");
        assert.equal(
          calls[exchangeIndex].options.method,
          script === "main.cjs" ? "POST" : "DELETE",
        );
      });
    }
  }
}

test("main reports a paused Cloudflare STS as disabled with its reason and requests nothing else", async () => {
  const { calls, writes, logs, fakeProcess } = await runScript("main.cjs", {
    inputHost: "",
    probe: { status: "disabled", reason: "Paused" },
  });
  assert.equal(fakeProcess.exitCode, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.href, "https://cf-sts.tempoxyz.net/status");
  assert.deepEqual(writes, []);
  assert.deepEqual(logs, [
    "::warning title=Cloudflare STS disabled::The Cloudflare STS is disabled: Paused. No Cloudflare API token was issued to this job.",
  ]);
});

test("an inconclusive Cloudflare STS status probe never blocks the exchange", async () => {
  for (const probe of [{ status: "draining" }, "not an object", null]) {
    const { calls, fakeProcess, logs } = await runScript("main.cjs", { inputHost: "", probe });
    assert.equal(fakeProcess.exitCode, undefined, JSON.stringify(probe));
    assert.equal(calls.length, 4, JSON.stringify(probe));
    const notes = logs.filter((line) => !line.startsWith("::add-mask::"));
    assert.equal(notes.length, 1, JSON.stringify(probe));
    assert.match(notes[0], /^Cloudflare STS status check was inconclusive \(unrecognized response\); continuing with the exchange\.$/);
  }
});

test("main falls back cleanly on IPv4-only runners and older STS deployments", async () => {
  for (const runnerIp of ["ipv4-only", "unsupported"]) {
    const { calls, fakeProcess } = await runScript("main.cjs", {
      inputHost: "",
      runnerIp,
    });
    assert.equal(fakeProcess.exitCode, undefined, runnerIp);
    assert.equal(calls.length, 4, runnerIp);
    assert.equal(calls[2].url.pathname, "/sts/runner-ip");
    assert.equal(calls[2].options.family, 6);
    assert.equal(calls[3].url.pathname, "/sts/exchange");
    assert.equal(calls[3].options.family, undefined);
    assert.equal(calls[3].options.headers["x-cloudflare-sts-ip-proof"], undefined);
  }
});

test("main falls back to automatic address selection on IPv6-only runners", async () => {
  for (const exchangeErrorCode of ["ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL", "ENOTFOUND"]) {
    const { calls, proof, fakeProcess } = await runScript("main.cjs", {
      inputHost: "",
      runnerIp: "ipv6-only",
      exchangeErrorCode,
    });
    assert.equal(fakeProcess.exitCode, undefined, exchangeErrorCode);
    assert.equal(calls.length, 5, exchangeErrorCode);
    assert.equal(calls[2].url.pathname, "/sts/runner-ip");
    assert.equal(calls[2].options.family, 6);
    assert.equal(calls[3].url.pathname, "/sts/exchange");
    assert.equal(calls[3].options.family, 4);
    assert.equal(calls[4].url.pathname, "/sts/exchange");
    assert.equal(calls[4].options.family, undefined, exchangeErrorCode);
    assert.equal(calls[4].options.headers["x-cloudflare-sts-ip-proof"], proof);
  }
});

test("main keeps family 4 on dual-stack retries after transient IPv4 errors", async () => {
  for (const scenario of [{ exchangeErrorCode: "ECONNRESET" }, { exchangeErrorCode: "ETIMEDOUT" }, { abortFirstExchange: true }]) {
    const { calls, proof, fakeProcess } = await runScript("main.cjs", {
      inputHost: "",
      ...scenario,
    });
    assert.equal(fakeProcess.exitCode, undefined, JSON.stringify(scenario));
    assert.equal(calls.length, 5, JSON.stringify(scenario));
    assert.equal(calls[3].url.pathname, "/sts/exchange");
    assert.equal(calls[3].options.family, 4);
    assert.equal(calls[4].url.pathname, "/sts/exchange");
    assert.equal(calls[4].options.family, 4, JSON.stringify(scenario));
    assert.equal(calls[4].options.headers["x-cloudflare-sts-ip-proof"], proof);
  }
});

test("exchange and cleanup use the runner's Enterprise Server OIDC URL", async () => {
  const oidcUrl = "https://git.example.test/_services/token/runner?api-version=2";
  for (const script of ["main.cjs", "post.cjs"]) {
    const { calls, probes, host, fakeProcess } = await runScript(script, { oidcUrl });
    assert.equal(fakeProcess.exitCode, undefined);
    const requested = calls[probes].url;
    assert.equal(requested.origin + requested.pathname, oidcUrl.split("?")[0]);
    assert.equal(requested.searchParams.get("api-version"), "2");
    assert.equal(requested.searchParams.get("audience"), host);
    const exchangeCall = calls.find((c) => c.url.pathname === "/sts/exchange");
    assert.equal(exchangeCall.options.headers.Authorization, "Bearer signed-oidc-token");
  }
});
