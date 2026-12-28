# Docker Build & Push

Build a container image once with Buildx and push it to all configured registries (Docker Hub and `dkr.tempoxyz.org` by default) in parallel using `regctl` with chunked uploads.

If a registry is unavailable, the action adds a warning annotation and still succeeds as long as one registry receives the image, even if the one that failed is the registry in `image`. It fails only if every registry fails. Once one registry has the image, the others get ten more minutes, or three times as long as the first took if that is longer. A job that then deploys from one registry should check `failed-registries` first.

Every tag goes to Docker Hub, `dkr.tempoxyz.org` and `additional-registries`. A full reference in `tags` keeps its own repository and also goes to the registry it names. A bare tag also goes to the registry in `image`. Log in to each registry first, with [`docker-login`](../docker-login).

## Inputs

| Name | Description | Required | Default |
|------|-------------|----------|---------|
| `context` | Docker build context | Yes | |
| `file` | Dockerfile path (relative to context) | No | `""` |
| `image` | Full image name (e.g. `docker.io/tempoxyz/myapp`) | Yes | |
| `tags` | Additional tags (newline-separated) | No | `""` |
| `include-sha-tag` | Add `image:sha-<short>` to the tag list | No | `true` |
| `labels` | Image labels (newline-separated) | No | `""` |
| `platforms` | Target platforms | No | `linux/amd64` |
| `push` | Push the image | No | `true` |
| `push-all-registries` | Push to all registries in parallel via `regctl` (`false` opts out) | No | `true` |
| `dockerhub-registry` | Docker Hub host to include in parallel push (empty opts out) | No | `docker.io` |
| `cloudflare-registry` | Cloudflare fallback registry host (empty opts out) | No | `dkr.tempoxyz.org` |
| `cloudflare-blob-chunk` | Chunk size in bytes for Cloudflare uploads (≥ 5 MiB) | No | `99614720` |
| `cloudflare-blob-max` | Monolithic blob limit in bytes before chunking | No | `99614720` |
| `req-concurrent` | Maximum concurrent `regctl` requests per registry | No | `6` |
| `additional-registries` | Extra registry hosts (newline- or comma-separated) | No | `""` |
| `build-args` | Build arguments (newline-separated `KEY=VALUE`) | No | `""` |
| `target` | Docker build target | No | `""` |
| `cache-from` | Cache sources | No | `""` |
| `cache-to` | Cache destinations | No | `""` |
| `provenance` | Generate provenance attestations | No | `true` |

## Outputs

| Name | Description |
|------|-------------|
| `short-sha` | 7-char short SHA of the commit |
| `digest` | Image digest (`sha256:...`) |
| `pushed-registries` | Comma-separated registries that received the image |
| `failed-registries` | Comma-separated registries that failed during parallel push |

## Usage

```yaml
- uses: tempoxyz/gh-actions/actions/docker-build-push@<commit-sha>
  with:
    context: .
    image: docker.io/tempoxyz/myapp
    tags: |
      docker.io/tempoxyz/myapp:latest

# To push to the image's own registry only:
- uses: tempoxyz/gh-actions/actions/docker-build-push@<commit-sha>
  with:
    context: .
    image: ghcr.io/tempoxyz/myapp
    push-all-registries: "false"
```
