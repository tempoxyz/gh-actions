const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const { exchange } = require("./main.cjs");
const { release } = require("./post.cjs");

const jwt = "header.payload.signature";
const token = "dckr_oat_synthetic";
const lease_id = "11111111-1111-4111-8111-111111111111.22222222-2222-4222-8222-222222222222";
const ok = (body) => ({ status: 200, body: JSON.stringify(body) });

function setup(t, responses, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), "docker-sts-action-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "output");
  const state = join(dir, "state");
  writeFileSync(output, "");
  writeFileSync(state, "");

  const env = {
    INPUT_POLICY: "publish-image",
    ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example/token?api-version=2.0&audience=old",
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
    GITHUB_OUTPUT: output,
    GITHUB_STATE: state,
    ...overrides,
  };
  const calls = [];
  const masks = [];
  const sleeps = [];
  const send = async (url, options, body) => {
    calls.push({ url: url.href, ...options, ...(body === undefined ? {} : { body }) });
    const response = responses[calls.length - 1];
    if (response instanceof Error) throw response;
    return response;
  };

  return {
    run: () => exchange(env, send, (mask) => masks.push(mask), async (ms) => sleeps.push(ms), {
      random: () => 0.5,
    }),
    post: (stateOverrides) => release({
      ...env,
      ...Object.fromEntries(readFileSync(state, "utf8").trim().split("\n")
        .filter(Boolean).map((line) => `STATE_${line}`.split("="))),
      ...stateOverrides,
    }, send, (message) => masks.push(message), async () => {}),
    calls,
    masks,
    sleeps,
    output: () => readFileSync(output, "utf8"),
    state: () => readFileSync(state, "utf8"),
  };
}

test("requests the Docker STS audience and publishes only the masked OAT", async (t) => {
  const action = setup(t, [ok({ value: jwt }), ok({ token, lease_id, username: "tempoxyz" })]);

  await action.run();
  assert.deepEqual(action.calls, [
    {
      url: "https://oidc.example/token?api-version=2.0&audience=dkr-sts.tempoxyz.org",
      headers: { authorization: "Bearer request-token" },
      timeoutMs: 10_000,
    },
    {
      url: "https://dkr-sts.tempoxyz.org/sts/exchange?identity=publish-image&ttl=15m",
      method: "POST",
      headers: { authorization: `Bearer ${jwt}` },
      timeoutMs: 60_000,
    },
  ]);
  assert.deepEqual(action.masks, [`::add-mask::${jwt}`, `::add-mask::${lease_id}`, `::add-mask::${token}`]);
  assert.equal(action.output(), `token=${token}\n`);
  assert.equal(action.state(), `identity=publish-image\nlease_id=${lease_id}\n`);
});

test("passes the requested TTL", async (t) => {
  const action = setup(t, [ok({ value: jwt }), ok({ token, lease_id })], { INPUT_TTL: "5m" });

  await action.run();
  assert.equal(new URL(action.calls[1].url).searchParams.get("ttl"), "5m");
});

for (const [name, overrides, error] of [
  ["malformed policy", { INPUT_POLICY: "a&ttl=60m" }, /policy/],
  ["out-of-range TTL", { INPUT_TTL: "61m" }, /ttl/],
  ["missing action state", { GITHUB_STATE: "" }, /GITHUB_STATE/],
  ["missing OIDC permission", { ACTIONS_ID_TOKEN_REQUEST_TOKEN: "" }, /id-token: write/],
  ["insecure OIDC endpoint", { ACTIONS_ID_TOKEN_REQUEST_URL: "http://oidc.example" }, /URL is invalid/],
]) {
  test(`rejects ${name} before making a request`, async (t) => {
    const action = setup(t, [], overrides);

    await assert.rejects(action.run(), error);
    assert.equal(action.calls.length, 0);
    assert.equal(action.output(), "");
  });
}

test("rejects a malformed OIDC token before exchange", async (t) => {
  const action = setup(t, [ok({ value: "invalid" })]);

  await assert.rejects(action.run(), /valid token/);
  assert.equal(action.calls.length, 1);
  assert.deepEqual(action.masks, []);
});

test("reports an STS refusal without logging its body or repeating the mint", async (t) => {
  const action = setup(t, [ok({ value: jwt }), { status: 503, body: "sensitive upstream text" }]);

  await assert.rejects(action.run(), { message: "Docker STS exchange failed (HTTP 503)" });
  assert.equal(action.calls.length, 2);
  assert.equal(action.output(), "");
});

const refusal = (status, error, { retryable, retryAfter } = {}) => ({
  status,
  headers: retryAfter === undefined ? {} : { "retry-after": retryAfter },
  body: JSON.stringify({ error, ...(retryable ? { retryable: true } : {}) }),
});
const signInRefusal = refusal(
  503,
  "unable to issue Docker Hub token: Docker Hub otp failed (429)",
  { retryable: true, retryAfter: "30" },
);

test("retries a retryable refusal after the requested delay and publishes the token", async (t) => {
  const action = setup(t, [
    ok({ value: jwt }),
    signInRefusal,
    signInRefusal,
    ok({ token, lease_id, username: "tempoxyz" }),
  ]);

  await action.run();
  assert.equal(action.calls.length, 4);
  assert.deepEqual(action.sleeps, [31_250, 32_500]);
  assert.equal(action.output(), `token=${token}\n`);
  assert.match(action.masks[1], /^Docker STS exchange refused \(HTTP 503\): .*otp failed \(429\); retrying in 31250ms \(retry 1\/3\)\.$/);
});

test("backs off without a requested delay and stops after three retries", async (t) => {
  const refused = refusal(503, "unable to issue Docker Hub token: Docker Hub create failed (403)", {
    retryable: true,
  });
  const action = setup(t, [ok({ value: jwt }), refused, refused, refused, refused]);

  await assert.rejects(action.run(), {
    message: "Docker STS exchange failed (HTTP 503): unable to issue Docker Hub token: Docker Hub create failed (403)",
  });
  assert.equal(action.calls.length, 5);
  assert.deepEqual(action.sleeps, [3_750, 7_500, 15_000]);
  assert.equal(action.output(), "");
});

for (const [name, response] of [
  ["a non-retryable 502", refusal(502, "unable to issue Docker Hub token: Docker Hub create failed (400)")],
  ["a paused service", refusal(503, "Docker STS provisioning is paused")],
  ["a 503 that is not JSON", { status: 503, headers: { "retry-after": "1" }, body: "retryable: true" }],
]) {
  test(`does not repeat the exchange after ${name}`, async (t) => {
    const action = setup(t, [ok({ value: jwt }), response, ok({ token, lease_id })]);

    await assert.rejects(action.run(), /Docker STS exchange failed \(HTTP 50[23]\)/);
    assert.equal(action.calls.length, 2);
    assert.deepEqual(action.sleeps, []);
  });
}

test("retries transient GitHub OIDC failures before exchanging for a token", async (t) => {
  const action = setup(t, [
    new Error("HTTPS request failed"),
    new Error("HTTPS request timed out"),
    { status: 503, body: "unavailable" },
    ok({ value: jwt }),
    ok({ token, lease_id, username: "tempoxyz" }),
  ]);

  await action.run();
  assert.deepEqual(action.calls.map((call) => new URL(call.url).hostname), [
    "oidc.example",
    "oidc.example",
    "oidc.example",
    "oidc.example",
    "dkr-sts.tempoxyz.org",
  ]);
  assert.deepEqual(action.sleeps, [1_000, 2_000, 4_000]);
  assert.equal(action.output(), `token=${token}\n`);
});

test("stops after a permanent GitHub OIDC rejection without retrying", async (t) => {
  const action = setup(t, [{ status: 401, body: "sensitive upstream text" }]);

  await assert.rejects(action.run(), { message: "GitHub OIDC request failed (HTTP 401)" });
  assert.equal(action.calls.length, 1);
  assert.deepEqual(action.sleeps, []);
  assert.equal(action.output(), "");
});

test("reports GitHub OIDC transport failures after exhausting retries without calling Docker STS", async (t) => {
  const action = setup(t, Array.from({ length: 6 }, () => new Error("HTTPS request failed")));

  await assert.rejects(action.run(), { message: "GitHub OIDC request failed: HTTPS request failed" });
  assert.equal(action.calls.length, 6);
  assert.deepEqual(action.sleeps, [1_000, 2_000, 4_000, 8_000, 16_000]);
  assert.equal(action.output(), "");
});

test("does not repeat the exchange after a request error", async (t) => {
  const action = setup(t, [ok({ value: jwt }), new Error("HTTPS request timed out"), ok({ token })]);

  await assert.rejects(action.run(), { message: "Docker STS exchange failed: HTTPS request timed out" });
  assert.equal(action.calls.length, 2);
  assert.deepEqual(action.sleeps, []);
});

test("reports the STS error text only when it is a short plain line", async (t) => {
  const action = setup(t, [ok({ value: jwt }), refusal(502, "line one\n::error::injected")]);

  await assert.rejects(action.run(), { message: "Docker STS exchange failed (HTTP 502)" });
});

test("rejects an unsafe output without emitting a workflow command", async (t) => {
  const action = setup(t, [ok({ value: jwt }), ok({ lease_id, token: token + "\nother=unsafe" })]);

  await assert.rejects(action.run(), /valid Docker Hub token/);
  assert.deepEqual(action.masks, [`::add-mask::${jwt}`, `::add-mask::${lease_id}`]);
  assert.equal(action.output(), "");
  assert.match(action.state(), /lease_id=/);
});

test("publishes a masked token from an older service and skips post cleanup", async (t) => {
  const action = setup(t, [ok({ value: jwt }), ok({ token })]);
  await action.run();
  await action.post();

  assert.equal(action.output(), `token=${token}\n`);
  assert.equal(action.state(), "");
  assert.equal(action.calls.length, 2);
  assert.equal(action.masks.length, 3);
  assert.equal(action.masks[0], `::add-mask::${jwt}`);
  assert.match(action.masks[1], /^::warning title=Docker STS cleanup::.*no lease ID/);
  assert.equal(action.masks[2], `::add-mask::${token}`);
});

for (const malformedLease of [null, "", "invalid-lease"]) {
  test(`rejects a malformed lease (${JSON.stringify(malformedLease)})`, async (t) => {
    const action = setup(t, [ok({ value: jwt }), ok({ token, lease_id: malformedLease })]);
    await assert.rejects(action.run(), /valid lease ID/);
    assert.equal(action.output(), "");
    assert.equal(action.state(), "");
    assert.deepEqual(action.masks, [`::add-mask::${jwt}`]);
  });
}

test("post requests fresh OIDC and sends only the saved lease to DELETE", async (t) => {
  const freshJwt = "new.payload.signature";
  const action = setup(t, [ok({ value: jwt }), ok({ token, lease_id }), ok({ value: freshJwt }), { status: 204 }]);
  await action.run();
  await action.post();

  const [oidc, deletion] = action.calls.slice(2);
  assert.equal(oidc.url, "https://oidc.example/token?api-version=2.0&audience=dkr-sts.tempoxyz.org");
  assert.equal(deletion.url, "https://dkr-sts.tempoxyz.org/sts/exchange?identity=publish-image");
  assert.equal(deletion.method, "DELETE");
  assert.equal(deletion.headers.authorization, `Bearer ${freshJwt}`);
  assert.deepEqual(JSON.parse(deletion.body), { lease_id });
  assert.equal(action.masks.at(-1), "Docker STS lease released.");
});

test("post retries transient deletion errors and skips cleanup without state", async (t) => {
  const action = setup(t, [ok({ value: jwt }), {
    status: 502,
    body: "sensitive upstream text",
  }, new Error("HTTPS request timed out"), { status: 204 }]);
  await action.post();
  assert.equal(action.calls.length, 0);
  await action.post({ STATE_identity: "publish-image", STATE_lease_id: lease_id });
  assert.deepEqual(action.calls.map((call) => call.method), [undefined, "DELETE", "DELETE", "DELETE"]);
});

test("post retries transient OIDC failures before revoking the lease", async (t) => {
  const action = setup(t, [
    new Error("HTTPS request timed out"),
    { status: 429, headers: { "retry-after": "1" } },
    ok({ value: jwt }),
    { status: 204 },
  ]);
  await action.post({ STATE_identity: "publish-image", STATE_lease_id: lease_id });

  assert.deepEqual(action.calls.map((call) => new URL(call.url).hostname), [
    "oidc.example",
    "oidc.example",
    "oidc.example",
    "dkr-sts.tempoxyz.org",
  ]);
  assert.equal(action.calls[3].method, "DELETE");
  assert.equal(action.calls[3].headers.authorization, `Bearer ${jwt}`);
});

test("post stops after a permanent OIDC rejection", async (t) => {
  const action = setup(t, [{ status: 401, body: "sensitive upstream text" }]);
  await assert.rejects(action.post({ STATE_identity: "publish-image", STATE_lease_id: lease_id }), {
    message: "GitHub OIDC request failed (HTTP 401)",
  });
  assert.equal(action.calls.length, 1);
});

test("post neither retries a permanent rejection nor reports its response body", async (t) => {
  const action = setup(t, [ok({ value: jwt }), { status: 403, body: "sensitive upstream text" }]);
  await assert.rejects(action.post({ STATE_identity: "publish-image", STATE_lease_id: lease_id }), {
    message: "Docker STS lease release failed (HTTP 403)",
  });
  assert.equal(action.calls.length, 2);
});

test("uses the runner's Enterprise Server OIDC URL for exchange and lease release", async (t) => {
  const oidcUrl = "https://git.example.test/_services/token/runner";
  const action = setup(t, [ok({ value: jwt }), ok({ token, lease_id }),
    ok({ value: "fresh.payload.signature" }), { status: 204 }], {
    ACTIONS_ID_TOKEN_REQUEST_URL: oidcUrl,
  });

  await action.run();
  await action.post();

  for (const index of [0, 2]) {
    const url = new URL(action.calls[index].url);
    assert.equal(url.origin + url.pathname, oidcUrl);
    assert.equal(url.searchParams.get("audience"), "dkr-sts.tempoxyz.org");
  }
  assert.equal(action.calls[1].headers.authorization, `Bearer ${jwt}`);
  assert.equal(action.calls[3].headers.authorization, "Bearer fresh.payload.signature");
});

test("target=registry mints a masked registry JWT without state or lease cleanup", async (t) => {
  const regJwt = "regHeader.regPayload.regSig";
  const action = setup(t, [ok({ value: jwt }), ok({ token: regJwt, username: "jwt", target: "registry" })], {
    INPUT_TARGET: "registry",
  });
  await action.run();

  const exchangeReq = new URL(action.calls[1].url);
  assert.equal(exchangeReq.searchParams.get("target"), "registry");
  assert.equal(action.state(), "");
  assert.match(action.output(), /registry-token=regHeader\.regPayload\.regSig/);
  assert.match(action.output(), /registry-available=true/);
  assert.match(action.output(), /dockerhub-available=false/);
  assert.ok(action.masks.includes(`::add-mask::${regJwt}`));
});

test("target=all requests both targets in parallel and gracefully degrades when Docker Hub is down", async (t) => {
  const regJwt = "regHeader.regPayload.regSig";
  const dir = mkdtempSync(join(tmpdir(), "docker-sts-all-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "output");
  const state = join(dir, "state");
  writeFileSync(output, "");
  writeFileSync(state, "");
  const logs = [];

  const send = async (url) => {
    const parsed = new URL(url);
    if (parsed.hostname === "oidc.example") return ok({ value: jwt });
    if (parsed.searchParams.get("target") === "registry") {
      return ok({ token: regJwt, username: "jwt", target: "registry" });
    }
    return { status: 502, body: JSON.stringify({ error: "Docker Hub login failed (503)" }) };
  };

  await exchange(
    {
      INPUT_POLICY: "publish-image",
      INPUT_TTL: "15m",
      INPUT_TARGET: "all",
      ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example/token",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "req-token",
      GITHUB_OUTPUT: output,
      GITHUB_STATE: state,
      GITHUB_REPOSITORY_OWNER_ID: "211589300",
    },
    send,
    (msg) => logs.push(msg),
    async () => {},
  );

  const outText = readFileSync(output, "utf8");
  assert.match(outText, /token=$/m);
  assert.match(outText, /registry-token=regHeader\.regPayload\.regSig/);
  assert.match(outText, /dockerhub-available=false/);
  assert.match(outText, /registry-available=true/);
  assert.ok(logs.some((line) => line.startsWith("::warning title=Docker STS degraded::")));
});

test("target=all fails when both Docker Hub and registry targets fail", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "docker-sts-all-fail-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "output");
  const state = join(dir, "state");
  writeFileSync(output, "");
  writeFileSync(state, "");

  const send = async (url) => {
    if (new URL(url).hostname === "oidc.example") return ok({ value: jwt });
    return { status: 502, body: JSON.stringify({ error: "upstream unavailable" }) };
  };

  await assert.rejects(
    exchange(
      {
        INPUT_POLICY: "publish-image",
        INPUT_TTL: "15m",
        INPUT_TARGET: "all",
        ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example/token",
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: "req-token",
        GITHUB_OUTPUT: output,
        GITHUB_STATE: state,
        GITHUB_REPOSITORY_OWNER_ID: "211589300",
      },
      send,
      () => {},
      async () => {},
    ),
    /All Docker STS targets failed/,
  );
});
