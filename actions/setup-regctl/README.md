# Setup regctl

Install a checksum-verified [`regctl`](https://github.com/regclient/regclient) binary and optionally configure per-registry chunked blob upload limits (used for registries with request body size caps such as Cloudflare Workers).

## Inputs

| Name | Description | Required | Default |
|------|-------------|----------|---------|
| `version` | Pinned `regclient` release tag | No | `v0.12.1` |
| `registry` | Registry host to configure with chunk limits (empty skips) | No | `dkr.tempoxyz.org` |
| `blob-chunk` | Chunk size in bytes for chunked blob uploads (minimum 5 MiB) | No | `99614720` |
| `blob-max` | Monolithic blob size limit in bytes before chunking | No | `99614720` |
| `req-concurrent` | Maximum concurrent requests per registry | No | `6` |

## Usage

```yaml
- uses: tempoxyz/gh-actions/actions/setup-regctl@<commit-sha>
```
