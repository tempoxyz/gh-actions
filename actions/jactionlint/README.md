# jactionlint

Lint GitHub Actions workflows, composite actions, and Dependabot configuration
with [jactionlint](https://jactionlint.jdx.dev/). The action installs a pinned,
attested release on x86-64 or ARM64 Linux runners. It uses the `correctness`
profile and runs shellcheck and pyflakes when those programs are on `PATH`.

The [Scan GitHub Actions workflow](../../.github/workflows/scan-github-actions.yml)
and [composite action](../scan-github-actions) use this same linter alongside zizmor.

| Input | Description | Default |
|-------|-------------|---------|
| `args` | Arguments passed to jactionlint | `--color` |
| `workflows-only` | Lint the workflow files under `.github/workflows`. Use `args` for options only in this mode. | `false` |

```yaml
steps:
  - uses: actions/checkout@<sha>
    with:
      persist-credentials: false
  - uses: tempoxyz/gh-actions/actions/jactionlint@<sha>
```

To lint a single workflow, pass its path in `args`.

```yaml
- uses: tempoxyz/gh-actions/actions/jactionlint@<sha>
  with:
    args: --color .github/workflows/ci.yml
```

Set repository-specific rules in `.github/jactionlint.yaml`.

On GitHub Enterprise Server the job's token is only good on the appliance, so
the action reads the release's public attestations from github.com anonymously
and verifies them offline with `gh attestation verify --bundle`, under the same
repository, signer workflow and tag constraints.

The old `actions/actionlint` path is a deprecated alias. Update callers to
`actions/jactionlint` and use long options such as `--color` when updating their pins.
