# Docker Login

Log in to GHCR and optionally Docker Hub.

## Inputs

| Name | Description | Required | Default |
|------|-------------|----------|---------|
| `ghcr-token` | GitHub token for GHCR login | Yes | |
| `dockerhub-username` | Docker Hub username (if omitted, Docker Hub login is skipped) | No | `""` |
| `dockerhub-token` | Docker Hub token | No | `""` |

## Usage

```yaml
- uses: tempoxyz/gh-actions/actions/docker-login@main
  with:
    ghcr-token: ${{ secrets.GITHUB_TOKEN }}

# With Docker Hub: a short-lived token from a Docker STS policy for this
# workflow. See ../docker-sts/README.md.
# - The job needs id-token: write. Runs without an OIDC token, such as fork
#   pull requests and Dependabot, fail at this step, so skip it there.
# - The token lasts ttl (15m by default, 60m at most, and the policy may cap
#   it lower). Request it right before the push.
# - The token can only do what the policy grants. If the job pulls images
#   from Docker Hub, the policy must also grant */*/public pull.
- uses: tempoxyz/gh-actions/actions/docker-sts@8efd99019fb561c683944543d254b30f9da07ca6 # 2026-11-30T06-59-06Z-8efd9901
  id: docker-sts
  if: github.event.pull_request.head.repo.fork != true && github.actor != 'dependabot[bot]'
  with:
    policy: my-docker-policy
    ttl: 30m
- uses: tempoxyz/gh-actions/actions/docker-login@8efd99019fb561c683944543d254b30f9da07ca6 # 2026-11-30T06-59-06Z-8efd9901
  with:
    ghcr-token: ${{ secrets.GITHUB_TOKEN }}
    dockerhub-username: tempoxyz
    dockerhub-token: ${{ steps.docker-sts.outputs.token }}
```
