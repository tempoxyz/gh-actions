# gh-actions

Reusable GitHub Actions for the Tempo organization.

## Actions

| Action | Description |
|--------|-------------|
| [`osv-scanner-action`](actions/osv-scanner-action) | Scan dependencies and compare vulnerabilities with OSV |
| [`jactionlint`](actions/jactionlint) | Lint GitHub Actions workflows with the attested jactionlint release
| [`docker-login`](actions/docker-login) | Log in to GHCR and optionally Docker Hub
| [`docker-sts`](actions/docker-sts) | Exchange GitHub OIDC tokens for short-lived Docker Hub tokens
| [`docker-build-push`](actions/docker-build-push) | Build and push Docker images
| [`docker-metadata-tags`](actions/docker-metadata-tags) | Standard Tempo Docker tagging strategy
| [`cosign-sign`](actions/cosign-sign) | Sign container images with cosign
| [`publish-event`](actions/publish-event) | POST webhook events to downstream systems
| [`cloudflare-sts`](actions/cloudflare-sts) | Exchange GitHub OIDC tokens for short-lived Cloudflare API tokens with automatic cleanup
| [`github-sts`](actions/github-sts) | Exchange GitHub OIDC tokens for short-lived GitHub App tokens
| [`notify-slack`](actions/notify-slack) | Post a Slack message through slack-notifier with the job's GitHub OIDC token; the sender comes from a reviewed policy, and no Slack token is needed
| [`secure-runner`](actions/secure-runner) | Start Harden Runner and install Aegis with short-lived credentials
| [`ensure-secure-runner`](actions/ensure-secure-runner) | Fail unless every workflow job starts with the `secure-runner` action
| [`harden-runner`](actions/harden-runner) | Start Harden Runner with authenticated StepSecurity policy-store access, falling back to the inline policy on fork pull requests or when no StepSecurity credential can be obtained
| [`socket-sts`](actions/socket-sts) | Exchange GitHub OIDC tokens for short-lived Socket API tokens
| [`aegis`](actions/aegis) | Install Aegis with a short-lived, repository-scoped Socket token, or warn and skip installation when setup fails
| [`create-pull-request`](actions/create-pull-request) | Commit working-tree changes and open a PR
| [`skill-sync`](actions/skill-sync) | Copy agent skills from their source repositories and verify generated copies against a lock file
| [`pr-audit-comment`](actions/pr-audit-comment) | Handle PR audit issue-comment commands
| [`setup-rust-build`](actions/setup-rust-build) | Install Rust toolchain, mold linker, and sccache
| [`setup-foundry`](actions/setup-foundry) | Install Foundry toolchain from an attested release
| [`setup-argo-cli`](actions/setup-argo-cli) | Install Argo Workflows CLI from a signature-verified release
| [`setup-pinact`](actions/setup-pinact) | Install pinact from an attested release
| [`setup-terraform`](actions/setup-terraform) | Install Terraform verified against HashiCorp's signed checksums
| [`setup-helm`](actions/setup-helm) | Install Helm verified against the maintainers' GPG signatures
| [`npm-publish`](actions/npm-publish) | Pack and publish npm packages in dependency order with npm trusted publishing (OIDC)
| [`cargo-dependency-changes`](actions/cargo-dependency-changes) | Detect selected Cargo dependency version/source changes without running repository code |
| [`cargo-cooldown`](actions/cargo-cooldown) | Reject crates.io dependencies newer than the configured cooldown
| [`cargo-publish`](actions/cargo-publish) | Publish a Cargo workspace to crates.io in dependency order with trusted publishing (OIDC)
| [`codex-repair`](actions/codex-repair) | Repair Rust dependency migrations on the runner with bounded independent checks |
| [`cloudflare-deploy-broker`](actions/cloudflare-deploy-broker) | Deploy an attested Cloudflare Worker through the deploy broker |
| [`cloudflare-deploy-broker-delete-preview`](actions/cloudflare-deploy-broker-delete-preview) | Delete a closed pull request's Cloudflare Preview through the deploy broker |
| [`cloudflare-deploy-broker-promote`](actions/cloudflare-deploy-broker-promote) | Promote or roll back a staged Worker rollout through the deploy broker |

### Caller organizations

Actions that exchange the job's GitHub OIDC token with a Tempo service check the
repository owner first, against the organizations that service accepts
([`actions/caller-org.cjs`](actions/caller-org.cjs), mirrored from each service's
allowlist). Outside them, such as in a fork in another account, the token actions
fail before requesting a token, and `secure-runner` and `harden-runner` skip the
exchange and fall back as they do on fork pull requests.

### Installer verification

Every tool these actions and workflows download is verified with the strongest proof its
publisher offers, in addition to a checksum; a checksum from the same release cannot detect a
release that was compromised end to end. The only accepted reason to skip a check is a large
wall-clock cost.

### 3rd Party Actions

Copies of outside actions, vendored under [`vendor/`](vendor/) so they count as
tempoxyz-owned under the org's Actions policy. Each copy is an exact upstream commit
recorded in [`vendor-manifest.yml`](vendor-manifest.yml); the version column links to the
upstream README at that commit. Reference them as
`tempoxyz/gh-actions/vendor/<owner>/<repo>[/<path>]@<commit-sha>` (see [Versioning](#versioning)),
with the same inputs and outputs as upstream. To add or update one, edit the manifest with
`node vendor/add.mjs owner/repo@<tag>` or bump `ref`/`sha`, run `node vendor/sync.mjs`, and
commit the result; CI fails if `vendor/` or this table drift from the manifest. Details of
what is excluded from each copy and why are in the manifest `notes`.

<!-- vendored-actions:begin -->
| Action | Version | Description |
|--------|---------|-------------|
| [`1password/install-cli-action`](https://github.com/1password/install-cli-action/blob/142aef31e730ad2c57fc9db9db0a5d9186d290f2/README.md) | main (`142aef3`) | Install 1Password CLI in your pipeline |
| [`1password/load-secrets-action`](https://github.com/1password/load-secrets-action/blob/f74a6b504ca74e27d11823059419e7468e72871c/README.md) | main (`f74a6b5`) | Make secrets from 1Password Connect available as environment variables in the next steps. |
| [`CodSpeedHQ/action`](https://github.com/CodSpeedHQ/action/blob/c2058708ea029e949a868d084b0d21d18d9de53a/README.md) | main (`c205870`) | Continuous benchmarking and performance checks |
| [`DeterminateSystems/nix-installer-action`](https://github.com/DeterminateSystems/nix-installer-action/blob/3138316df39ed29be04236d7ffc686fa525866aa/README.md) | main (`3138316`) | Install Nix with the Determinate Nix Installer. See: https://github.com/DeterminateSystems/nix-installer |
| [`EmbarkStudios/cargo-deny-action`](https://github.com/EmbarkStudios/cargo-deny-action/blob/9c67a826e39827395bfa619cd85cb2aaeb43cfaa/README.md) | main (`9c67a82`) | Help manage Cargo crate dependencies and validate licenses |
| [`JasonEtco/create-an-issue`](https://github.com/JasonEtco/create-an-issue) | v2.9.2 (`1b14a70`) | Creates a new issue using a template with front matter. |
| [`SocketDev/action`](https://github.com/SocketDev/action/blob/d1e3aa68ee9fdbfcee6988cd2535cf8e7034a169/README.md) | main (`d1e3aa6`) | GitHub Action to run Socket in CLI or Firewall mode |
| [`Swatinem/rust-cache`](https://github.com/Swatinem/rust-cache/blob/f0d9c3887740aee45f6153b24b3a6b815192ec16/README.md) | master (`f0d9c38`) | A GitHub Action that implements smart caching for rust/cargo projects with sensible defaults. |
| [`amannn/action-semantic-pull-request`](https://github.com/amannn/action-semantic-pull-request/blob/4e8becf171763c78261f71cd41a7095dde4f74e3/README.md) | main (`4e8becf`) | Ensure your PR title matches the Conventional Commits spec (https://www.conventionalcommits.org/). |
| [`anchore/sbom-action`](https://github.com/anchore/sbom-action/blob/6b31fa7e2d592e47d95d2a5e0520a7352d47ead5/README.md) | main (`6b31fa7`) | Creates an SBOM (Software Bill Of Materials) from your code and container images |
| [`aquasecurity/setup-trivy`](https://github.com/aquasecurity/setup-trivy/blob/81e514348e19b6112ce2a7e3ecbafe19c1e1f567/README.md) | main (`81e5143`) | Install Trivy binary from release page |
| [`aquasecurity/trivy-action`](https://github.com/aquasecurity/trivy-action/blob/8f28faec26515256b6d22074d1d2a8986f4cbd87/README.md) | master (`8f28fae`) | Scans container images for vulnerabilities with Trivy |
| [`astral-sh/setup-uv`](https://github.com/astral-sh/setup-uv/blob/07a047e608db84b3d8c06cd9a7c7dcc9c355c18e/README.md) | v10.3.2 (`07a047e`) | Set up your GitHub Actions workflow with a specific version of uv. |
| [`aws-actions/configure-aws-credentials`](https://github.com/aws-actions/configure-aws-credentials/blob/bfb7dd8bb70aaa904cdc53cb6bae2fd43e78589b/README.md) | main (`bfb7dd8`) | Configures AWS credentials for use in subsequent steps in a GitHub Action workflow |
| [`biomejs/setup-biome`](https://github.com/biomejs/setup-biome/blob/21f9d12eb1adf00171b25b251de1539a153e416f/README.md) | main (`21f9d12`) | Setup the Biome CLI in GitHub Actions |
| [`bullfrogsec/bullfrog`](https://github.com/bullfrogsec/bullfrog/blob/48c64bce915a545f0911bc9f67aa696f684ac1ea/README.md) | main (`48c64bc`) | Block unauthorized outbound traffic (egress) in your Github workflows |
| [`changesets/action`](https://github.com/changesets/action/blob/ae32849d5ba541f9ae29e40e22a623bc13562f51/README.md) | v2.1.2 (`ae32849`) | A GitHub action to automate releases with Changesets |
| [`cloudflare/wrangler-action`](https://github.com/cloudflare/wrangler-action/blob/953926a2e2182532811c01a25e53647d93bf07c0/README.md) | v4.1.3 (`953926a`) | Deploy your Cloudflare projects from GitHub using Wrangler |
| [`dblock/create-a-github-issue`](https://github.com/dblock/create-a-github-issue) | v3.4.0 (`a25e69c`) | Creates a new GitHub issue using a template. |
| [`dependabot/fetch-metadata`](https://github.com/dependabot/fetch-metadata/blob/0960109a4dd6d503321a0abfa87b9768962ddd12/README.md) | main (`0960109`) | Extract information from about the dependency being updated by a Dependabot-generated PR |
| [`depot/bake-action`](https://github.com/depot/bake-action/blob/1d58c2668346981089b088b7ef36755b206b20e9/README.md) | main (`1d58c26`) | GitHub Action to build Docker images via Bake with Depot |
| [`depot/build-push-action`](https://github.com/depot/build-push-action/blob/98e78adca7817480b8185f474a400b451d74e287/README.md) | main (`98e78ad`) | Build and push Docker images with Depot |
| [`depot/pull-action`](https://github.com/depot/pull-action/blob/a913e06772c98ecd2361a8cc49bec81592dc6600/README.md) | main (`a913e06`) | Pull images from the Depot ephemeral registry. |
| [`depot/setup-action`](https://github.com/depot/setup-action/blob/91bc8495a33ebfc504ffc89e5674379ccf23c29c/README.md) | main (`91bc849`) | Installs the Depot CLI into the GitHub Actions environment |
| [`docker/build-push-action`](https://github.com/docker/build-push-action/blob/c3c9e263c25d99ce0380d002d59b67737d91b0dc/README.md) | master (`c3c9e26`) | Build and push Docker images with Buildx |
| [`docker/login-action`](https://github.com/docker/login-action/blob/783ae9cac559640a24c9212dfa6cd9e998252f9a/README.md) | master (`783ae9c`) | GitHub Action to login against a Docker registry |
| [`docker/metadata-action`](https://github.com/docker/metadata-action/blob/8e671d84a3bd81afdfc4fdbb96a42b07c2a80934/README.md) | master (`8e671d8`) | GitHub Action to extract metadata (tags, labels) for Docker |
| [`docker/setup-buildx-action`](https://github.com/docker/setup-buildx-action/blob/f87e5991a6d7451dcb8d9637bfbc97413f497069/README.md) | master (`f87e599`) | Set up Docker Buildx |
| [`docker/setup-docker-action`](https://github.com/docker/setup-docker-action/blob/2bf61fb9464cc67f0cbdeabed6aa0380accd1c70/README.md) | master (`2bf61fb`) | Set up Docker for use in GitHub Actions by downloading and installing a version of Docker CE |
| [`docker/setup-qemu-action`](https://github.com/docker/setup-qemu-action/blob/99012661954931238ded8c8b007157a8430204e1/README.md) | master (`9901266`) | Install QEMU static binaries |
| [`dtolnay/rust-toolchain`](https://github.com/dtolnay/rust-toolchain/blob/6bed0761d98439e5a578e2877258200ad565ba87/README.md) | stable (`6bed076`) | Install the Rust toolchain |
| [`expo/expo-github-action`](https://github.com/expo/expo-github-action/blob/eab7a230208c952974db8c3245cfd78402c7b385/README.md) | main (`eab7a23`) | Publish, build or manage your Expo app with GitHub Actions |
| [`google-github-actions/auth`](https://github.com/google-github-actions/auth/blob/12060449e87204eca501a11f2f7f1483024afff0/README.md) | main (`1206044`) | Authenticate to Google Cloud from GitHub Actions via Workload Identity Federation or service account keys. |
| [`google-github-actions/setup-gcloud`](https://github.com/google-github-actions/setup-gcloud/blob/01af06c41d9aa0790d6fdc8f0b982b768ca4d102/README.md) | main (`01af06c`) | Downloads, installs, and configures a Google Cloud SDK environment. Adds the `gcloud` CLI command to the $PATH. |
| [`goreleaser/goreleaser-action`](https://github.com/goreleaser/goreleaser-action/blob/73cd4ffe39ceae11aafd47343ff35e8be087f14c/README.md) | master (`73cd4ff`) | GitHub Action for GoReleaser, a release automation tool for Go projects |
| [`gradle/actions`](https://github.com/gradle/actions/blob/f9f39a915cd0648dca917c72880100a59df96944/README.md) | main (`f9f39a9`) | A collection of actions for building Gradle projects, as well as generating a dependency graph via Dependency Submission. |
| [`grafana/setup-k6-action`](https://github.com/grafana/setup-k6-action/blob/43b9fc21641a76002687994433dd586f56e791b1/README.md) | v1.2.2 (`43b9fc2`) | Install a specific version of k6 and setup the environment for running k6 tests |
| [`helm/chart-releaser-action`](https://github.com/helm/chart-releaser-action/blob/fae9146b935c45c307b67c4495043ea3fd3e3355/README.md) | main (`fae9146`) | Host a Helm charts repo on GitHub Pages |
| [`helm/chart-testing-action`](https://github.com/helm/chart-testing-action/blob/f3ef15d8179cc3d72028604dfbf96178583a50a2/README.md) | main (`f3ef15d`) | Install the Helm chart-testing tool |
| [`imjasonh/setup-crane`](https://github.com/imjasonh/setup-crane/blob/feee3b6bb0d4c68370f256a4502498c9227e5c6b/README.md) | main (`feee3b6`) | Install and authorize crane |
| [`jakebailey/pyright-action`](https://github.com/jakebailey/pyright-action/blob/f277f677b2586fde498a7165829b97c010e7365f/README.md) | main (`f277f67`) | Run pyright |
| [`jaxxstorm/action-install-gh-release`](https://github.com/jaxxstorm/action-install-gh-release/blob/bf70de40c93c2ff1f57fd656e9f9996d1cbc4f9d/README.md) | master (`bf70de4`) | Install binaries from GitHub releases |
| [`jayanta525/github-pages-directory-listing`](https://github.com/jayanta525/github-pages-directory-listing/blob/c5ac9e85017f0b2d89e895481755243411004208/README.md) | main (`c5ac9e8`) | Github Action to generate directory listing index for Github Pages |
| [`lycheeverse/lychee-action`](https://github.com/lycheeverse/lychee-action/blob/649b0e4890508ea3e11ea6b3ee35ce899a25afd5/README.md) | master (`649b0e4`) | Quickly check links in Markdown, HTML, and text files |
| [`mobile-dev-inc/action-maestro-cloud`](https://github.com/mobile-dev-inc/action-maestro-cloud/blob/854f4005c1ef637d20b7007d428d23afe17c9665/README.md) | main (`854f400`) | Upload your app to Maestro Cloud to run your Flows in CI |
| [`mozilla-actions/sccache-action`](https://github.com/mozilla-actions/sccache-action/blob/fc920bf0ec8de6ee65d409111f7ec508035751ba/README.md) | main (`fc920bf`) | Setup sccache action |
| [`openai/codex-action`](https://github.com/openai/codex-action/blob/86365089eb2b84e0a8fb0717b304f8bdcb13b20e/README.md) | main (`8636508`) | Run `codex exec` with a prompt. |
| [`oven-sh/setup-bun`](https://github.com/oven-sh/setup-bun/blob/0c5077e51419868618aeaa5fe8019c62421857d6/README.md) | main (`0c5077e`) | Download, install, and setup Bun to your path. |
| [`peaceiris/actions-gh-pages`](https://github.com/peaceiris/actions-gh-pages/blob/84c30a85c19949d7eee79c4ff27748b70285e453/README.md) | v4.1.0 (`84c30a8`) | GitHub Actions for GitHub Pages 🚀 Deploy static files and publish your site easily. Static-Site-Generators-friendly. |
| [`peter-evans/create-pull-request`](https://github.com/peter-evans/create-pull-request/blob/59910dc44801a4d984ba473b7c2f20b850f9a584/README.md) | main (`59910dc`) | Creates a pull request for changes to your repository in the actions workspace |
| [`planetscale/setup-pscale-action`](https://github.com/planetscale/setup-pscale-action/blob/8b6055d4d012db7edc513e2aa5c2493f89c48832/README.md) | main (`8b6055d`) | Installs the PlanetScale CLI |
| [`pnpm/action-setup`](https://github.com/pnpm/action-setup/blob/ea17c68df8912ef543352723c149a84f56e3d413/README.md) | master (`ea17c68`) | Install pnpm package manager |
| [`ruby/setup-ruby`](https://github.com/ruby/setup-ruby/blob/14594264cd68ce8a2345dd349bc3d138a4ef85c8/README.md) | master (`1459426`) | Download a prebuilt Ruby and add it to the PATH in 5 seconds |
| [`rust-lang/crates-io-auth-action`](https://github.com/rust-lang/crates-io-auth-action/blob/9c067fc5d5c254b33978fed918cb50c032549d0e/README.md) | main (`9c067fc`) | Retrieve a temporary crates.io access token using trusted publishing. |
| [`shallwefootball/upload-s3-action`](https://github.com/shallwefootball/upload-s3-action/blob/0d261a6f15b3b2e209dfebdecace4b100c04f95b/README.md) | master (`0d261a6`) | Upload directory to S3 |
| [`sigstore/cosign-installer`](https://github.com/sigstore/cosign-installer/blob/828df1e55de306ba29db814d6057ddae71883cda/README.md) | main (`828df1e`) | Installs cosign and includes it in your path |
| [`step-security/harden-runner`](https://github.com/step-security/harden-runner/blob/aebdcf6156ab6691adf63218240e476564a1ed4c/README.md) | main (`aebdcf6`) | Harden-Runner provides runtime security for GitHub-hosted and self-hosted runners |
| [`taiki-e/install-action`](https://github.com/taiki-e/install-action/blob/83ac0ad63c0167e6f06796fab0fce28db1bf3db0/README.md) | main (`83ac0ad`) | GitHub Action for installing development tools |
| [`tailscale/github-action`](https://github.com/tailscale/github-action/blob/d1b6cd204f8dceda5b3eaad7f1f767be390056cd/README.md) | main (`d1b6cd2`) | Connect your GitHub Action workflow to Tailscale |
| [`tailscale/gitops-acl-action`](https://github.com/tailscale/gitops-acl-action/blob/5a4a17f5708e9bf96f4ee915a95e9f83c2eebe1a/README.md) | main (`5a4a17f`) | Push changes to Tailscale and run ACL tests in CI |
| [`wevm/frog`](https://github.com/wevm/frog/blob/242e306ebb19fbe77b6b3bcffcd9430743f5117a/README.md) | main (`242e306`) |  |
| [`zizmorcore/zizmor-action`](https://github.com/zizmorcore/zizmor-action/blob/ee3f1bf153a9caa7d162d7324ef8314ec3f91862/README.md) | main (`ee3f1bf`) | Run zizmor from GitHub Actions 🌈 |
<!-- vendored-actions:end -->

## Usage

Reference actions using `tempoxyz/gh-actions/actions/<name>@main` (pin to a commit SHA in production — see [Versioning](#versioning)):

```yaml
steps:
  - uses: tempoxyz/gh-actions/actions/setup-rust-build@main
    with:
      toolchain: stable
      components: clippy,rustfmt

  - uses: tempoxyz/gh-actions/actions/docker-login@main
    with:
      ghcr-token: ${{ secrets.GITHUB_TOKEN }}

  - uses: tempoxyz/gh-actions/actions/publish-event@main
    with:
      url: ${{ secrets.EVENTS_ARGS }}
      event-type: registry_package
      tag: sha-${{ steps.shortsha.outputs.shortsha }}
```

### Secure runner

Use `secure-runner` as the first step in a job. The default STS hosts are `ss-sts.tempoxyz.net` for StepSecurity and
`socket-sts.tempoxyz.net` for Socket.
Set `aegis-version` to a published tag to pin the installed Aegis release;
otherwise Secure Runner downloads the latest stable release from the Aegis server.

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - name: Secure runner
        uses: tempoxyz/gh-actions/actions/secure-runner@<commit-sha>

      - uses: actions/checkout@<commit-sha>

      - run: make test
```

The default fallback egress policy is `audit`. Set `egress-policy: block` and, if needed,
`allowed-endpoints` for workflows that should fail closed when no stored policy applies.
Secure Runner performs the Step Security STS exchange at the start of its main entrypoint before starting Harden Runner,
because Harden Runner fetches its policy when it starts. The short-lived API key is
passed only to the vendored Harden Runner process and is revoked during post-job cleanup.

### GitHub Enterprise Server

GitHub Enterprise Server (gh.tehq.net) can't reference this repository: it
resolves only GitHub-owned actions from github.com and can't call reusable
workflows outside the appliance. A GHES job fetches a pinned commit of this
public repository anonymously, before any other step, and runs its actions from
the workspace. actions/checkout empties a workspace that isn't already the
repository, so fetch the commit again after checkout for the steps and post-job
cleanup that still use it:

```yaml
- name: Fetch tempoxyz/gh-actions
  env:
    GH_ACTIONS_SHA: <commit-sha> # <release tag>
    GIT_TERMINAL_PROMPT: "0"
  run: |
    set -euo pipefail
    git init --quiet .tempo-gh-actions
    git -C .tempo-gh-actions remote add origin https://github.com/tempoxyz/gh-actions.git
    git -C .tempo-gh-actions sparse-checkout set actions vendor/step-security/harden-runner
    git -C .tempo-gh-actions -c credential.helper= fetch --quiet --no-tags --depth=1 --filter=blob:none origin "$GH_ACTIONS_SHA"
    git -C .tempo-gh-actions checkout --quiet --detach FETCH_HEAD
    test "$(git -C .tempo-gh-actions rev-parse HEAD)" = "$GH_ACTIONS_SHA"
- name: Secure runner
  uses: ./.tempo-gh-actions/actions/secure-runner
  with:
    deploy-on-self-hosted-vm: "true"
    token: ""
```

Pass `token: ""` to Secure Runner: GitHub Enterprise Server's token is only good
on the appliance. The Cloudflare, Docker, GitHub and StepSecurity STS actions,
[`cloudflare-deploy-broker`](actions/cloudflare-deploy-broker) and
[`jactionlint`](actions/jactionlint) work on GHES. GHES downloads every action
a composite action references, even in a step that is skipped, so the vendored
zizmor composite fails there: its SARIF upload names a github/codeql-action
commit GHES's bundled copy lacks. Run its `action.sh` directly instead, offline.
The broker's trusted build workflow and the dependency scan for GHES live in
gh.tehq.net/tempo/gh-actions, generated from a pinned release of this
repository's workflows; its README shows both scans.

## Versioning

Examples in this repo use `@main` for brevity. **For production, pin to a full commit SHA** — branch refs like `@main` are mutable, and the bundled `scan-github-actions` workflow flags unpinned uses. Every commit merged to `main` receives an annotated timestamp tag. Use that tag in the trailing comment; Pinact requires it and verifies that it resolves to the pinned SHA:

```yaml
uses: tempoxyz/gh-actions/actions/setup-rust-build@<commit-sha> # 2026-09-21T18-36-40Z
```

The SHA is the immutable reference; the timestamp comment records the reviewed, tagged release.

Within this repository, use `$/` for actions and reusable workflows. These
references resolve to the same commit as the calling action or workflow.
Use GitHub Actions runner 2.338.2 or newer for nested composite references.

## Reusable Workflows

| Workflow | Description | Source |
|----------|-------------|--------|
| [`dependency-update`](actions/dependency-update/README.md) | Bounded dependency and CI repair on the runner with tool setup and STS publication | Rust repositories |
| [`pr-audit`](#pr-audit) | Publish a `pr_audit` event when a PR is labeled (read-only) | tempo, zones |
| [`label-prs`](#label-prs) | Label new PRs from their linked issue | tempo, zones |
| [`scan-github-actions`](#scan-github-actions) | Security scan, lint, and optional action pin policy checks | any |
| [`dependency-scan`](#dependency-scan) | Detect newly introduced dependency vulnerabilities with OSV | Linux, macOS, Windows |
| [`reproducible-build`](#reproducible-build) | Reproducible build verification | tempo |
| [`reproducible-image-verify`](#reproducible-image-verify) | Compare a Depot candidate image's binary with an independent clean rebuild | zones |
| [`reproducible-eif-verify`](#reproducible-eif-verify) | Compare independently built unsigned Nitro EIF measurements | zones |
| [`rust-lint`](#rust-lint) | Shared Rust clippy, fmt, typos, and deny checks | rust repos |
| [`rust-deny`](#rust-deny) | Deny-only wrapper around rust-lint | rust repos |
| [`rust-fmt`](#rust-fmt-and-rust-clippy) | Formatting-only wrapper around rust-lint | rust repos |
| [`rust-clippy`](#rust-fmt-and-rust-clippy) | Clippy-only wrapper around rust-lint | rust repos |
| [`rust-build-binaries`](#rust-build-binaries) | Build Rust binaries and upload artifacts | rust repos |
| [`changesets-release`](#changesets-release) | Changesets version PR, then npm trusted publishing, tags and GitHub releases | JavaScript packages |
| [`tempo-extension`](#tempo-extension) | Build, sign, and publish a `tempo` CLI extension to cli.tempo.xyz | api, wallet-cli |
| [`cargo-update-pr`](#cargo-update-pr) | Open a scheduled `cargo update` PR with a cooldown | tempo, reth |
| [`auto-assign-pr`](#auto-assign-pr) | Auto-assign the author to their PR | tempo |
| [`cloudflare-deploy-broker-build`](actions/cloudflare-deploy-broker/README.md) | Build and attest a Cloudflare Worker for the deploy broker | Worker repos |

Reference reusable workflows using `tempoxyz/gh-actions/.github/workflows/<name>.yml@main` (pin to a commit SHA in production — see [Versioning](#versioning)).

### `changesets-release`

Releases a JavaScript workspace with [Changesets](https://github.com/changesets/changesets) and
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers), with no npm token. On every
push to the default branch it opens or updates the version pull request, or, once that pull
request has merged, publishes the new versions with [`npm-publish`](actions/npm-publish), then
tags them and creates their GitHub releases from their CHANGELOG sections.

Jobs that run the repository's code (`version`, which runs the version script and changelog
plugins with a read-only token, and `pack`, which builds) have no environment, so neither npm nor
the STS trusts them. `version-pr` and `release` run in the `changesets` environment and mint
`github-sts` tokens, and `publish` runs in `npm`; none of these three runs repository or
dependency code, and none reads what the code-running jobs wrote except as checked data (the
version patch, which becomes the pull request, and tarballs checked against the plan and npm).

```yaml
# .github/workflows/release.yml
on:
  push:
    branches: [main]

permissions: {}

jobs:
  release:
    permissions:
      contents: read
      pull-requests: read # the version job's changelog plugins read pull requests
      id-token: write
    uses: tempoxyz/gh-actions/.github/workflows/changesets-release.yml@<sha> # <tag>
    with:
      build-command: pnpm build
```

Inputs: `node-version` (`24`), `install-command` (`pnpm install --frozen-lockfile --ignore-scripts`),
`version-script` (`pnpm changeset version`), `build-command`, `packages`, `package-manager`,
`dist-tag` (prereleases default to the tag in `.changeset/pre.json`), `access` (empty keeps each package's
`publishConfig.access`), `provenance`, `environment` (`npm`), `github-environment` (`changesets`),
`version-paths` (extra paths the version script may change), `sts-policy` (`changesets`), `pr-title` and `github-releases` (`true`). Output: `published`. pnpm and bun
are set up from their lockfiles.

The calling job must grant at least `contents: read`, `pull-requests: read` and `id-token: write`: a reusable workflow's jobs cannot ask for more than their caller grants.

Setup in the calling repository:

- **npm:** for each package, add a GitHub Actions trusted publisher naming the repository, the
  **calling** workflow file (`release.yml` above) and the environment `npm`. The environment is
  required: without it the pack job, which runs build code, could publish. Then disallow tokens
  under Publishing access.
- **Environments:** create `npm` and `changesets`, each limited to the default branch.
- **github-sts:** `.github/sts/changesets.sts.yaml` must accept this reusable workflow, since the
  OIDC token's `job_workflow_ref` names it, not the caller:

  ```yaml
  subject: repo:<owner>@<owner-id>/<repo>@<repo-id>:environment:changesets
  claim_pattern:
    workflow_ref: <owner>/<repo>/\.github/workflows/release\.yml@refs/heads/main
    job_workflow_ref: tempoxyz/gh-actions/\.github/workflows/changesets-release\.yml@.+
  permissions:
    contents: write
    pull_requests: write
  ```

  The `environment:changesets` subject is what keeps the pack job, which has no environment,
  from minting a token.
- The version pull request accepts only regular files under `package.json`, `CHANGELOG.md`, `.changeset/`,
  lockfiles and `version-paths`, and in `package.json` only the version and workspace dependency
  ranges. Lockfile contents are not checked: review lockfile changes in the version pull request,
  which CI runs with the repository's secrets before anyone reviews it.
- Drop `changeset publish` from the repository's scripts: this workflow publishes and tags.
  If a publish fails partway, rerun the failed jobs: the publish job then counts the versions its
  first attempt uploaded as released, and the release job tags them. (A later release that
  publishes something also tags versions an interrupted release uploaded, when the package
  already has older tags; a push that publishes nothing does not.) Every tag
  is created at the commit the workflow runs on, including tags for versions published earlier or
  by hand, which may have been built from other contents.

### `pr-audit`

Publishes a `pr_audit` event when a pull request receives a configured label. This reusable workflow is **read-only** against repository contents. Comment-driven audit commands are handled separately by the [`pr-audit-comment`](actions/pr-audit-comment) composite action in a caller-owned job (see below).

#### Label audits (read-only)

```yaml
name: PR Audit

on:
  pull_request:
    types: [labeled]

jobs:
  pr-audit:
    uses: tempoxyz/gh-actions/.github/workflows/pr-audit.yml@main
    permissions:
      contents: read
    with:
      environment: pr-audit
      required-labels: |
        cyclops
        agentic-audit
    secrets:
      EVENTS_KEY: ${{ secrets.EVENTS_KEY }}
      EVENTS_CERT: ${{ secrets.EVENTS_CERT }}
      EVENTS_ARGS: ${{ secrets.EVENTS_ARGS }}
```

Optional inputs:

- `required-label` — label that triggers audit publishing (default: `cyclops`); kept for compatibility
- `required-labels` — comma or newline-separated labels that trigger audit publishing; when set, this overrides `required-label`
- `environment` — GitHub Environment name, such as `pr-audit`, used to gate audit publishing
- `branch` / `pr-number` — target for ad-hoc `workflow_dispatch` callers
- `require-completed-audit` — publish a `Cyclops audit run` merge-gate status (default: `false`)
- `env` — audit environment: `prod`/`production` (default), `staging`, or `ab` (both); non-prod values set `runner_channel` in the event
- `audit-on-push` — also publish on `opened`, `synchronize`, `reopened`, and `ready_for_review` for non-draft, same-repo, non-Dependabot pull requests (default: `false`); the caller must add those `pull_request` types. GitHub skips `pull_request` runs while a PR conflicts with its base, so callers with `pull_request_target` on the same types also publish those pushes from there
- `audit-on-command` — continue Warden reviews on `synchronize`, `reopened`, and `ready_for_review` after a successful plain `cyclops audit` command, including while the PR is draft (default: `false`). Requires the caller to subscribe to those events and use the matching `pr-audit-comment` action with `pull-requests: write`. Only GitHub Actions' successful command acknowledgement in the caller's audit environment opts in; private, dry-run, fast and other explicit review options remain one-off requests. Fork and Dependabot updates remain excluded. Add `pull_request_target` for conflicting PR updates; the workflow publishes through that event only when GitHub skipped the normal `pull_request` run.

When `require-completed-audit: true`, internal and non-Dependabot pull requests remain pending until `tempoxyz-bot` posts a completed Cyclops review; fork and Dependabot pull requests are exempt. Completed reviews remain valid after later commits. The caller must add `pull_request_target`, `pull_request_review`, and `merge_group` triggers, grant `pull-requests: read` and `statuses: write`, and require the resulting `Cyclops audit run` status on the protected branch. Reusable workflows cannot declare caller event triggers.

```yaml
on:
  pull_request:
    types: [labeled]
  pull_request_target: # zizmor: ignore[dangerous-triggers]
    types: [opened, reopened, synchronize, labeled, unlabeled]
  pull_request_review:
    types: [submitted]
  merge_group:

jobs:
  pr-audit:
    uses: tempoxyz/gh-actions/.github/workflows/pr-audit.yml@main
    permissions:
      contents: read
      pull-requests: read
      statuses: write
    with:
      require-completed-audit: true
    secrets:
      EVENTS_KEY: ${{ secrets.EVENTS_KEY }}
      EVENTS_CERT: ${{ secrets.EVENTS_CERT }}
      EVENTS_ARGS: ${{ secrets.EVENTS_ARGS }}
```

Repos that need protected environment gates, such as Zones' `environment: pr-audit` gate for `EVENTS_*`, should pass `environment: pr-audit` so the publish job preserves that approval boundary.

#### Comment-command audits (opt-in, privileged)

Because comment handling needs `issues: write` and `pull-requests: read`, it lives in a caller-owned job that runs the [`pr-audit-comment`](actions/pr-audit-comment) composite action rather than in the read-only reusable workflow. Add it alongside the label job:

```yaml
on:
  pull_request:
    types: [labeled]
  issue_comment:
    types: [created]

jobs:
  pr-audit:
    uses: tempoxyz/gh-actions/.github/workflows/pr-audit.yml@main
    permissions:
      contents: read
    with:
      environment: pr-audit
    secrets:
      EVENTS_KEY: ${{ secrets.EVENTS_KEY }}
      EVENTS_CERT: ${{ secrets.EVENTS_CERT }}
      EVENTS_ARGS: ${{ secrets.EVENTS_ARGS }}

  pr-audit-comment:
    if: >-
      github.event_name == 'issue_comment' &&
      github.event.issue.pull_request &&
      (
        startsWith(github.event.comment.body, 'cyclops audit') ||
        startsWith(github.event.comment.body, 'cyclops private audit') ||
        startsWith(github.event.comment.body, '@decofe cyclops audit') ||
        startsWith(github.event.comment.body, '@decofe cyclops private audit') ||
        startsWith(github.event.comment.body, 'derek audit')
      )
    runs-on: ubuntu-latest
    environment: pr-audit
    permissions:
      contents: read
      issues: write
      pull-requests: read
    steps:
      - uses: tempoxyz/gh-actions/actions/pr-audit-comment@main
        with:
          command-regex: '^(?:@decofe\s+)?(?:cyclops\s+(?:private\s+)?audit|derek\s+audit)\b'
          permission-check-mode: association
          allowed-associations: OWNER,MEMBER
          organization: tempoxyz
          events-key: ${{ secrets.EVENTS_KEY }}
          events-cert: ${{ secrets.EVENTS_CERT }}
          events-args: ${{ secrets.EVENTS_ARGS }}
          github-token: ${{ github.token }}
```

The comment surface supports:

- comments: `cyclops audit`, `cyclops private audit`, `@decofe cyclops audit`, `derek audit`
- arguments: `private`, `fast`, `perf`, `iterations=N`, `hours=N`, `config=PATH`, `models=...`, `run-label=LABEL`, `dry-run`, `env=staging|prod|ab`, `note="..."`

`default-env` (default `prod`) sets the environment for comments without `env=`; an explicit `env=` overrides it.

Set `permission-check-mode: org` (with `organization`) for org-membership API
checks. Use `permission-token` when those checks need a token distinct from the
one used for PR reads and status comments:

```yaml
          permission-check-mode: org
          organization: tempoxyz
          github-token: ${{ secrets.DEREK_BENCH_TOKEN }}
          permission-token: ${{ secrets.DEREK_BENCH_ACK_TOKEN }}
```

If `permission-token` is omitted, membership checks use `github-token` as
before. In `association` mode, `allowed-associations` controls which GitHub
commenter associations may trigger an audit. It defaults to
`OWNER,MEMBER,COLLABORATOR`. In both permission modes, authorization applies��h��.���z�������=ם��׬���i���k�{^w�=�f��"��e��h�֧v�]z������ڝ�횟�jz�׿w=�޸��Z����O��F���{~�u��֬��۳��r����i��h��-��