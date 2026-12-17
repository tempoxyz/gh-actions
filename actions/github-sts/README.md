# GitHub STS

Exchange a workflow's GitHub OIDC token for a short-lived limited-permission GitHub App token.

The caller must grant `id-token: write`. The action does not require stored
credentials: the STS verifies the signed GitHub OIDC token and authorizes it
against the trust policy in the target repository.

The action sends token exchanges with `POST /sts/exchange`; legacy action
versions that use `GET` remain compatible during the coordinated rollout.

## Inputs

| Name | Description | Required | Default |
|------|-------------|----------|---------|
| `scope` | Repository (`org/repo`) whose trust policy to use | No | Current repository |
| `policy` | Trust policy name (fetches file in `.github/sts/<policy>.sts.yaml` within `scope` repo) | Yes | |
| `ttl` | Requested maximum lifetime (`30s`, `5m`, or `1h`) | No | Service/policy maximum |
| `host` | GitHub STS hostname, without a scheme, port, or path | No | `gh-sts.tempoxyz.net` |
| `retry-timeout` | Total OIDC/exchange request and retry budget in seconds (1–3600) | No | `90` |

## Outputs

| Name | Description |
|------|-------------|
| `token` | Short-lived GitHub App installation token |
| `expires-at` | Token expiration timestamp |

## Production usage

```yaml
permissions:
  contents: read
  id-token: write

steps:
  - name: Fetch GitHub token via STS
    id: sts
    uses: tempoxyz/gh-actions/actions/github-sts@68a1e4645c9596fee5398dd1e2ba07f0a4aa6a71 # 2026-10-20T04-40-18Z-68a1e464
    with:
      policy: deploy # Uses .github/sts/deploy.sts.yaml as the permissions policy
      ttl: 15m

  - name: Use the token
    env:
      GH_TOKEN: ${{ steps.sts.outputs.token }}
    run: gh api "repos/${GITHUB_REPOSITORY}"
```

`ttl` is parsed and enforced by the STS. It must be a positive integer followed
by `s`, `m`, or `h`, resolve to no more than one hour, and cannot exceed the
policy's optional `max_ttl`. The effective lifetime is the shortest of the
requested TTL, the policy maximum, and GitHub's one-hour installation-token
limit. The `expires-at` output reports that effective deadline.

The action delegates caller authorization to the STS, which verifies the signed
GitHub OIDC token, checks its immutable numeric repository owner ID against the
server's allowlist, and enforces the target repository's trust policy. Rejected
exchanges fail the action.

Before requesting a token, the action also checks `GITHUB_REPOSITORY_OWNER_ID`
against a copy of that allowlist in [`../caller-org.cjs`](../caller-org.cjs) and
fails without contacting the STS when the owner is not on it. Onboarding an
organization therefore takes two changes: add it to the server's
`ALLOWED_ORG_IDS`, then add it to `caller-org.cjs` and have the organization pin
a release that includes it. Removing an organization takes effect at the server
immediately, with no repin.

The minted installation token is revoked through STS when the job finishes,
so its provider credential and STS ownership-ledger row are cleared together,
including after a failed or cancelled job. Direct GitHub revocation remains a
fail-safe if STS cleanup is unavailable. If the STS exchange is rejected,
the action prints the HTTP status and the server's safe error message (for
example, `trust policy: subject did not match`) to make policy and
configuration problems easier to diagnose.

OIDC requests, STS worker exchanges, and token revocations retry transient
network errors and HTTP `408`, `425`, `429`, or `5xx` responses up to five
times after the initial attempt, with exponential backoff (1, 2, 4, 8, and
16 seconds, each with up to 25% added jitter so parallel jobs do not retry in
lockstep). Other failures are returned immediately.

OIDC and exchange retries honor `Retry-After` (seconds or HTTP date) and
`x-ratelimit-reset` when `x-ratelimit-remaining` is zero. These delays are minimums:
the action never shortens them to fit its budget. A `429` without a usable
deadline waits at least 60 seconds. If the next retry would exceed
`retry-timeout`, the action fails with the next permitted retry time instead of
retrying early. Individual requests remain bounded to at most 10 seconds.

After a confirmed `429`, the action requests a fresh OIDC assertion after the
wait. Network errors and `5xx` retries reuse the original assertion, preserving
STS replay protection when a token may already have been minted. This does not
change post-job revocation retries. Deploy the STS `Retry-After` response support
before repinning callers; older STS versions use the 60-second `429` fallback.

Post-job revocation is best-effort. If neither the STS nor GitHub can serve the
revocation after retries, the post-job step reports a warning instead of failing
the job; the token expires at its requested TTL.

Before exchanging, the action asks the STS whether it is serving exchanges with
one empty `POST /status`. A paused STS answers
`{"status":"disabled","reason":"Paused"}`; the action then emits a warning
annotation titled "GitHub STS disabled" naming the reason and fails at once,
since the job needs the token, rather than retrying for the rest of
`retry-timeout`. Any other answer to the probe, or none, is inconclusive and the
exchange proceeds.

## GitHub Enterprise Server

Use the same action inputs on an Enterprise Server with an STS trust policy.
STS identifies the instance from the verified workflow OIDC assertion and reads
the policy on that instance. An omitted `scope` uses the workflow repository.
Cleanup tries STS first and falls back to the runner's Enterprise Server API.
