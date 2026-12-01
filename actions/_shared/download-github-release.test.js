const assert = require('node:assert/strict');
const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const downloader = path.join(__dirname, 'download-github-release.sh');
const powershellDownloader = path.join(__dirname, 'download-github-release.ps1');
const checksum = 'foundry_v1.8.3_linux_amd64.sha256';
const releasePath = `/releases/download/v1.8.3/${checksum}`;

async function download(t, responses, { curlOptions = [], powershell = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-foundry-test-'));
  t.after(() => fs.rmSync(directory, { force: true, recursive: true }));
  const destination = path.join(directory, checksum);
  fs.writeFileSync(destination, 'previous download');

  const requests = [];
  const redirects = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === releasePath) {
      requests.push(url);
      response.writeHead(302, { Location: `/signed?attempt=${requests.length - 1}` });
      response.end();
    } else {
      const attempt = Number(url.searchParams.get('attempt'));
      redirects.push(url.pathname);
      const status = responses[attempt] ?? 500;
      response.writeHead(status);
      response.end(status === 200 ? 'verified checksum bytes' : 'release download error');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const result = await new Promise((resolve) => {
    const url = `http://127.0.0.1:${server.address().port}${releasePath}`;
    const [command, ...args] = powershell
      ? ['pwsh', '-NoLogo', '-NoProfile', '-NonInteractive', '-File', powershellDownloader, url, destination]
      : ['bash', downloader, url, destination, ...curlOptions];
    execFile(command, args, {
      env: { ...process.env, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' },
      timeout: 10_000,
    }, (error, stdout, stderr) => resolve({ error, stderr }));
  });
  assert.deepEqual(redirects, requests.map(() => '/signed'));
  assert.deepEqual(fs.readdirSync(directory), [checksum], 'partial files should be removed');
  return { ...result, contents: fs.readFileSync(destination, 'utf8'), requests };
}

test('uses the canonical URL when the download succeeds', async (t) => {
  const result = await download(t, [200]);
  assert.equal(result.error, null, result.stderr);
  assert.deepEqual(result.requests.map((url) => url.search), ['']);
  assert.equal(result.contents, 'verified checksum bytes');
});

test('refreshes an expired redirect from the original release URL', async (t) => {
  const result = await download(t, [618, 200]);
  assert.equal(result.error, null, result.stderr);
  assert.equal(result.requests.length, 2);
  assert.equal(result.requests[0].search, '');
  assert.ok(result.requests[1].searchParams.get('release_retry'));
  assert.equal(result.contents, 'verified checksum bytes');
});

test('attempts two distinct refreshes and preserves the prior file on repeated 618', async (t) => {
  const result = await download(t, [618, 618, 618]);
  assert.equal(result.error?.code, 22);
  assert.equal(result.contents, 'previous download');
  assert.equal(result.requests.length, 3);
  const queries = result.requests.slice(1).map((url) => url.searchParams.get('release_retry'));
  assert.ok(queries.every(Boolean));
  assert.notEqual(queries[0], queries[1]);
});

test('preserves normal curl failure behavior on other HTTP errors', async (t) => {
  const result = await download(t, [403]);
  assert.equal(result.error?.code, 22);
  assert.equal(result.contents, 'previous download');
  assert.deepEqual(result.requests.map((url) => url.search), ['']);
});

test('passes through the caller’s curl retry options', async (t) => {
  const result = await download(t, [503, 200], { curlOptions: ['--retry', '1'] });
  assert.equal(result.error, null, result.stderr);
  assert.deepEqual(result.requests.map((url) => url.search), ['', '']);
  assert.equal(result.contents, 'verified checksum bytes');
});

const hasPowerShell = spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).status === 0;

test('PowerShell refreshes an expired redirect and publishes the successful download', { skip: !hasPowerShell }, async (t) => {
  const result = await download(t, [618, 200], { powershell: true });
  assert.equal(result.error, null, result.stderr);
  assert.equal(result.requests.length, 2);
  assert.equal(result.requests[0].search, '');
  assert.ok(result.requests[1].searchParams.get('release_retry'));
  assert.equal(result.contents, 'verified checksum bytes');
});

test('PowerShell stops after two fresh redirects and cleans up its partial file', { skip: !hasPowerShell }, async (t) => {
  const result = await download(t, [618, 618, 618], { powershell: true });
  assert.equal(result.error?.code, 1);
  assert.equal(result.contents, 'previous download');
  assert.equal(result.requests.length, 3);
  const queries = result.requests.slice(1).map((url) => url.searchParams.get('release_retry'));
  assert.ok(queries.every(Boolean));
  assert.notEqual(queries[0], queries[1]);
});

test('reusable workflows use the same retry implementation as the actions', () => {
  const helper = fs.readFileSync(downloader, 'utf8').split('\n').slice(1).join('\n').trimEnd();
  const workflows = { 'rust-build-binaries': 1, 'rust-clippy': 1, 'rust-typos': 1, 'scan-github-actions': 2 };
  for (const [name, count] of Object.entries(workflows)) {
    const workflow = fs.readFileSync(path.join(__dirname, '../../.github/workflows', `${name}.yml`), 'utf8');
    const functions = [...workflow.matchAll(/^ {10}download_github_release\(\) \(\n([\s\S]*?)^ {10}\)\n/gm)];
    assert.equal(functions.length, count, name);
    for (const [, body] of functions) assert.equal(body.replace(/^ {12}/gm, '').trimEnd(), helper, name);
  }
});
