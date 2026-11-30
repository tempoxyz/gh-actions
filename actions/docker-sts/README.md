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
