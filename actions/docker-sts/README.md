# Docker STS

Exchange the job's GitHub Actions OIDC token for a short-lived Docker Hub
organization access token. The job needs `permissions: id-token: write` and a
matching [Docker STS policy](https://github.com/tempoxyz/docker-sts#policies).

| Input | Description | Required | Default |
|-------|-------------|----------|---------|
| `policy` | Docker STS policy name | Yes | |
| `ttl` | Requested lifetime in minutes, from `5m` to `60m`. The policy may cap it. | No | `15m` |

The action returns one output, `token`. Use it as the Docker Hub password with
`tempoxyz` as the username.

Transient failures while fetching the GitHub Actions OIDC token (network errors,
timeouts, HTTP 408/425/429, or 5xx responses) are retried with backoff before
the Docker STS exchange runs.

If Docker STS refuses the exchange with a response marked retryable (HTTP
503 with `"retryable": true`), the action retries up to three times within
three minutes, waiting at least as long as the `Retry-After` header asks plus
a random delay, so jobs refused together don't retry at the same moment.
Docker STS marks only failures where Docker Hub cannot have issued a token,
such as a failed Docker Hub sign-in or a token request that Docker Hub
refused. Any other failure, including a timeout, fails the step without
repeating the exchange, because a token may have been issued. The failure
message includes Docker STS's error text, such as
`Docker Hub create failed (400)`.

The post step releases this job's lease on the token, including when an earlier
step fails. Docker STS revokes the token when the last lease is released. The
action warns and relies on token expiry if the service omits the lease or if
cleanup fails after retrying transient errors.

```yaml
permissions:
  id-token: write

steps:
  # Pin the reviewed action commit; do not use a mutable branch or tag.
  - uses: tempoxyz/gh-actions/actions/docker-sts@975fa4e713436bd016338fe21e903e362ceb4a8c
    id: docker-sts
    with:
      policy: my-docker-policy
      ttl: 5m

  - uses: tempoxyz/gh-actions/actions/docker-login@975fa4e713436bd016338fe21e903e362ceb4a8c
    with:
      ghcr-token: ${{ github.token }}
      dockerhub-username: tempoxyz
      dockerhub-token: ${{ steps.docker-sts.outputs.token }}
```

## GitHub Enterprise Server

The action uses the runner's OIDC endpoint for both exchange and lease release.
Use the same inputs on an Enterprise Server where STS has a policy for the
workflow. STS selects the policy using the verified issuer and repository.
