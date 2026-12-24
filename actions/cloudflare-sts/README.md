# Cloudflare STS

Exchange a GitHub Actions OIDC token for a short-lived Cloudflare API token.
The token is masked before being emitted as an output. A post-job hook uses a
fresh OIDC token to revoke and delete it when the job finishes.

The caller must grant `id-token: write` and be authorized by the selected STS
trust policy. The action runs on the runner-provided Node.js 24 runtime and
requires no dependency installation.

## Inputs

| Name | Description | Required | Default |
|------|-------------|----------|---------|
| `account` | Cloudflare account alias (`dev`, `prd`, `infra`, or `slate-public`) | Yes | |
| `policy` | STS trust policy name | Yes | |
| `ttl` | Requested token lifetime, such as `45s`, `5m`, or `1h`; maximum one hour | No | `15m` |
| `host` | STS hostname, without a scheme, port, or path | No | `cf-sts.tempoxyz.net` |

The service enforces the policy's permissions, supported accounts, and maximum
token lifetime. The action uses `host` for HTTPS requests and the OIDC audience,
and saves it for cleanup. For a custom endpoint, set `host: sts.example.com`.

## Outputs

| Name | Description |
|------|-------------|
| `token` | Sensitive short-lived Cloudflare API token |
| `expires-at` | Token expiration timestamp |
| `account-id` | Cloudflare account ID for the selected alias |

## Usage

Pin the action to a full commit SHA in production:

```yaml
permissions:
  contents: read
  id-token: write

steps:
  - name: Fetch Cloudflare token
    id: cloudflare-sts
    uses: tempoxyz/gh-actions/actions/cloudflare-sts@<commit-sha>
    with:
      account: prd
      policy: deploy
      ttl: 5m

  - name: Use the Cloudflare token
    env:
      CLOUDFLARE_API_TOKEN: ${{ steps.cloudflare-sts.outputs.token }}
      CLOUDFLARE_ACCOUNT_ID: ${{ steps.cloudflare-sts.outputs.account-id }}
    run: ./deploy.sh
```

The private token ID is saved in action state for cleanup and is not exposed as
an output. Cleanup uses `DELETE /sts/exchange` and can authenticate after the
minted Cloudflare token expires. If no token was minted, cleanup is skipped.

OIDC, exchange, and cleanup requests retry network errors and HTTP `408`, `425`,
`429`, or `5xx` responses up to five times, using exponential backoff. Each retry
sequence has a 90-second budget, including HTTP requests and waits. Token exchange
requests have a 60-second wall-clock timeout so the service can finish token
verification and its 30-second D1 readiness check before returning credentials.
Status, OIDC, and cleanup requests retain a 10-second timeout. All request timeouts
are shortened to fit the remaining retry budget. Retries reuse the OIDC assertion.

A `429` means the Cloudflare API's rate limit (1,200 requests per user per five
minutes), which a CI run minting tokens for many jobs at once can exceed. After
one, the sequence gets a six-minute budget and up to 15 retries, so it outlasts
the window, even if other failures follow. Its waits are jittered between half and
all of the backoff, capped at 60 seconds, so many jobs don't retry in step. A
`Retry-After` (seconds or HTTP date) is honored as the minimum wait; if it cannot
fit in the budget, the action fails without retrying early.

On dual-stack runners, the action first sends `POST /sts/runner-ip` over IPv6
(with a 3-second timeout) using the same OIDC assertion and passes the returned
proof in `x-cloudflare-sts-ip-proof` on an IPv4 `POST /sts/exchange` request so
the issued token accepts both runner address families. Single-stack runners and
endpoints without `/sts/runner-ip` fall back to automatic address selection.

Before requesting OIDC, the action asks the STS whether it is serving exchanges
with one empty `POST /status`. A paused STS answers
`{"status":"disabled","reason":"Paused"}`; the action then emits a warning
annotation titled "Cloudflare STS disabled" naming the reason and fails at once,
since the job needs the token, rather than retrying for the rest of the budget.
Any other answer to the probe, or none, is inconclusive and the exchange proceeds.

## Tests

```sh
node --test actions/cloudflare-sts/*.test.js
```

The repository's Action Tests workflow discovers these tests automatically.

## GitHub Enterprise Server

The action uses the runner's OIDC endpoint for both exchange and cleanup.
Use the same inputs on an Enterprise Server where STS has a policy for the
workflow. STS selects the policy using the verified issuer and repository.
