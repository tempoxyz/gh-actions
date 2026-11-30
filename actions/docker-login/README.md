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
# workflow (the job needs id-token: write). See ../docker-sts/README.md.
- uses: tempoxyz/gh-actions/actions/docker-sts@8efd99019fb561c683944543d254b30f9da07ca6 # 2026-11-30T06-59-06Z-8efd9901
  id: docker-sts
  with:
    policy: my-docker-policy
- uses: tempoxyz/gh-actions/actions/docker-login@main
  with:
    ghcr-token: ${{ secrets.GITHUB_TOKEN }}
    dockerhub-username: tempoxyz
    dockerhub-token: ${{ steps.docker-sts.outputs.token }}
```
