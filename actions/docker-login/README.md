# Docker Login

Log in to GHCR, Docker Hub, and Tempo's Cloudflare fallback registry (`dkr.tempoxyz.org`), with graceful degradation when both Docker Hub and Cloudflare credentials are supplied and one registry is unavailable.

## Inputs

| Name | Description | Required | Default |
|------|-------------|----------|---------|
| `ghcr-token` | GitHub token for GHCR login | No | `""` |
| `dockerhub-username` | Docker Hub username | No | `""` |
| `dockerhub-token` | Docker Hub token | No | `""` |
| `cloudflare-registry` | Cloudflare fallback registry hostname | No | `dkr.tempoxyz.org` |
| `cloudflare-username` | Username for Cloudflare registry login | No | `jwt` |
| `cloudflare-token` | Short-lived JWT for Cloudflare registry | No | `""` |
| `cloudflare-blob-chunk` | Chunk size in bytes for `regctl` uploads | No | `99614720` |
| `cloudflare-blob-max` | Monolithic blob limit in bytes before chunking | No | `99614720` |
| `cloudflare-req-concurrent` | Maximum concurrent `regctl` requests for Cloudflare | No | `6` |

## Usage

```yaml
- uses: tempoxyz/gh-actions/actions/docker-sts@<commit-sha>
  id: docker-sts
  with:
    policy: publish

- uses: tempoxyz/gh-actions/actions/docker-login@<commit-sha>
  with:
    ghcr-token: ${{ secrets.GITHUB_TOKEN }}
    dockerhub-username: tempoxyz
    dockerhub-token: ${{ steps.docker-sts.outputs.token }}
    cloudflare-token: ${{ steps.docker-sts.outputs.registry-token }}
```
