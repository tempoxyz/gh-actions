# Docker Build & Push

Build a container image once with Buildx and push it to all configured registries (Docker Hub and `dkr.tempoxyz.org` by default) in parallel using `regctl` with chunked uploads.

If one or more registries are unavailable during a parallel push, the action emits a warning annotation and succeeds as long as at least one registry receives the image. It fails only if every target registry fails.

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
| `cloudflare-blob-chunk` | Chunk size in bytes for Cloudflare uploads (≥ 5 MiB) | No | `52428800` |
| `cloudflare-blob-max` | Monolithic blob limit in bytes before chunking | No | `52428800` |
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
