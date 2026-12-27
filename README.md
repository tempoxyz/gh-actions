# gh-actions

Reusable GitHub Actions for the Tempo organization.

## Actions

| Action | Description |
|--------|-------------|
| [`osv-scanner-action`](actions/osv-scanner-action) | Scan dependencies and compare vulnerabilities with OSV |
| [`jactionlint`](actions/jactionlint) | Lint GitHub Actions workflows with the attested jactionlint release
| [`docker-login`](actions/docker-login) | Log in to GHCR, Docker Hub, and `dkr.tempoxyz.org`
| [`docker-sts`](actions/docker-sts) | Exchange GitHub OIDC tokens for short-lived Docker Hub tokens and `dkr.tempoxyz.org` JWTs
| [`docker-build-push`](actions/docker-build-push) | Build and push Docker images to all configured registries in parallel using `regctl`
| [`setup-regctl`](actions/setup-regctl) | Install a checksum-verified `regctl` binary and configure registry upload chunk limits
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
| [`cloudflare-deploy-broker-delete-app`](actions/cloudflare-deploy-broker-delete-app) | Delete a policy-free Worker through the deploy broker |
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
| [`cloudflare-deploy-broker-build-cf`](actions/cloudflare-deploy-broker/README.md) | Build and attest a cf CLI (`cloudflare.config.ts`) Worker for the deploy broker, without Wrangler | Worker repos |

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
`OWNER,MEMBER,COLLABORATOR`. In both permission modes, authorization applies to
the commenter, not the pull request author, so a trusted commenter can audit a
pull request from an external fork. `allow-same-author` is deprecated, has no
effect, and remains accepted only for compatibility with existing callers.

### `label-prs`

Labels newly opened pull requests by copying eligible labels from the issue linked in the pull request body.

```yaml
name: Label PRs

on:
  pull_request:
    types: [opened]

jobs:
  label-prs:
    uses: tempoxyz/gh-actions/.github/workflows/label-prs.yml@main
    permissions:
      contents: read
      issues: write
```

Caller workflows must grant these permissions on the reusable-workflow job. `contents: read` is needed to check out `tempoxyz/gh-actions`; `issues: write` reads issue labels and adds labels to the pull request through GitHub's Issues API.

The reusable workflow checks out `tempoxyz/gh-actions` at `github.workflow_sha`, so the bundled label script matches the pinned reusable workflow revision.

### `scan-github-actions`

The dedicated `scan-github-actions-ci.yml` caller runs on pull requests and pushes to `main` in this repository, scanning `.github actions` with jactionlint and pinact enabled. This includes the secure-runner policy check; CI does not invoke a separate scan or policy-check job. The reusable workflow only declares `workflow_call`.

Security scan and lint for GitHub Actions workflows: [zizmor](https://github.com/zizmorcore/zizmor) for security and [jactionlint](https://jactionlint.jdx.dev/) (with shellcheck/pyflakes) for workflow syntax and `run:` script correctness. Findings appear as GitHub workflow annotations and in the workflow log. The lint pass can be turned off with `jactionlint: false`.

Set `pinact: true` to also run [pinact](https://github.com/suzuki-shunsuke/pinact) in check-only mode. This enforces a default seven-day minimum age for pinned action commits, requires a trailing tag comment, and verifies that the tag resolves to the pinned SHA. Caller-local Pinact configuration is merged on top of the trusted default source and can override its threshold; callers that need an exception can set `verify-pin-comments: false`. Existing callers remain unchanged because the pinact check is opt-in.

zizmor, jactionlint, and the optional pinact policy run together in a single **Scan GitHub Actions** check. The reusable workflow is read-only against repository and Actions data and never requests `security-events: write`. To upload SARIF to GitHub code scanning, use the [composite action](actions/scan-github-actions) with `advanced-security: true` in a job you control (see its README).

```yaml
name: Scan GitHub Actions

on:
  push:
    branches: [main]
  pull_request:
  merge_group:
  workflow_dispatch:

permissions: {}

jobs:
  scan:
    name: Scan GitHub Actions
    uses: tempoxyz/gh-actions/.github/workflows/scan-github-actions.yml@main
    permissions:
      actions: read
      contents: read
      id-token: write
    with:
      pinact: true
```

For required-check setup and recovery from missing scans, see [Required status checks](actions/scan-github-actions/README.md#required-status-checks). Callers grant `id-token: write` for secure-runner OIDC authentication; no STS URL secret is needed.

To skip the secure-runner presence check entirely, including its annotations and summary, set:

```yaml
with:
  ensure-secure-runner: false
```

This controls the presence checker, not the secure-runner action that protects the scan job.

The secure-runner presence check fails on violations by default. To keep its reports without
blocking CI, set:

```yaml
with:
  secure-runner-fail-on-violation: false
```

This only makes the presence check advisory: violation annotations and the summary remain,
including the checker's existing error annotations and final warning. Existing Aegis and
StepSecurity steps, zizmor, jactionlint, and Pinact are unchanged. Missing secure-runner steps
will no longer block CI, so newly unprotected jobs can pass. Checker setup failures (such as
missing workflow paths) still fail.

By default zizmor scans the whole repo, so first-party workflows and actions anywhere (e.g. across a monorepo) are covered. Repos that vendor third-party workflows/actions can narrow zizmor's scope with the `paths` input (e.g. to `.github/`) to avoid flagging code they don't own. Pinact uses its own file discovery; monorepos with action manifests outside its defaults can set `files` in their Pinact configuration.

Optional inputs:

- `paths` (default: `.`) — whitespace-separated paths for zizmor to scan; narrow to e.g. `.github/` to exclude vendored or third-party trees
- `config` — path to a [zizmor config file](https://docs.zizmor.sh/usage/#configuration) for rule overrides. When empty, zizmor discovers a repository configuration when present.
- `jactionlint` (default: `true`) — run jactionlint (syntax, expression, and shellcheck/pyflakes checks) alongside the zizmor scan
- `ensure-secure-runner` (default: `true`) — set `false` to skip the presence check, including its annotations and summary
- `secure-runner-fail-on-violation` (default: `true`) — set `false` to report missing/misplaced/conditional secure-runner steps without failing the check
- `pinact` (default: `false`) — run pinact policy checks alongside zizmor and jactionlint
- `pin-config` (default: `.pinact.yaml`) — path to the caller repo's pinact configuration file; the default is optional when absent
- `pin-no-api` (default: `false`) — perform offline pin validation without API-based comment or minimum-age verification
- `verify-pin-comments` (default: `true`) — require a tag comment and verify that it resolves to the pinned SHA; set `false` for a repository-specific exception
- `verify-pin-min-age` (default: `true`) — verify current pins against configured minimum-age rules
- `pin-min-age` (default: `7`) — default minimum age in days for pinned action commits; caller-local Pinact configuration can override it
- `skip` (default: `false`) — skip the scan; see [Skipping a required scan](#skipping-a-required-scan)

### `dependency-scan`

**Dependency Scan** scans base and proposed revisions with our
[`osv-scanner-action`](actions/osv-scanner-action), then compares results to find
new vulnerabilities. Works on private repositories without GitHub Code Security or
Advanced Security. Uses Tempo-owned actions and GitHub’s `actions/checkout` and `actions/upload-artifact`.
Native OSV binaries are installed from GitHub releases and verified against pinned
checksums and SLSA provenance. Docker and Go are not required; the action uses Node.js
20+ for installation and reporting on Linux, macOS, and Windows.

```yaml
name: Dependency Scan

on:
  pull_request:
  merge_group:

permissions: {}

jobs:
  scan:
    uses: tempoxyz/gh-actions/.github/workflows/dependency-scan.yml@main
    permissions:
      contents: read
      id-token: write
```

Pin production callers to a full commit SHA. The dedicated
`dependency-scan-ci.yml` caller runs this workflow on this repository's
pull requests and merge groups on Linux, macOS, and Windows. It starts with `secure-runner`; the OIDC permission
is for runner protection, and no GitHub/OIDC credentials are forwarded to the native child processes.

By default, scans compare the event's base SHA with its merge SHA, including the
proposed merge result. Other events require both `base-ref` and `head-ref`;
`pull_request_target` and `workflow_run` are rejected. Both checkouts disable
credential persistence. Results live in an isolated runner temporary directory that survives switching
revisions. Native scans use the runner’s filesystem permissions; there is no
container or read-only mount.

New vulnerabilities fail the job by default. Existing findings are baselined using
OSV's occurrence-count and source/package/advisory comparison semantics. `fail-on-vuln: false` makes findings informational;
scanner failures and missing or malformed results still fail. A revision with no
supported dependency files is allowed and produces an empty inventory, so a PR
can introduce its first lockfile or remove its last one. OSV-supported lockfiles,
SBOMs, and manifests are scanned; unresolved or unsupported dependencies are not
an assurance of safety. Call analysis is disabled.

Results appear as annotations and in the job summary. Base/head JSON, diff JSON,
Markdown, and SARIF are retained together as an Actions artifact for five days,
including when the vulnerability gate fails. Nothing is uploaded to Code Scanning,
and no `security-events: write` or `pull-requests: write` permission is required.

| Input | Default | Description |
|-------|---------|-------------|
| `scan-args` | `--recursive` then `./` | One source scan argument per line; format/output/call-analysis flags are managed internally |
| `fail-on-vuln` | `true` | Fail on newly introduced vulnerabilities |
| `base-ref`, `head-ref` | Event base/merge SHAs | Explicit revision overrides |
| `checkout-submodules` | `false` | Recursively check out submodules |
| `runs-on` | `ubuntu-latest` | Linux, macOS, or Windows runner with Node.js 20+ |
| `timeout-minutes` | `40` | Job timeout, including binary downloads and verification retries |
| `artifact-name` | `dependency-scan` | Set a unique name for each matrix invocation |
| `skip` | `false` | Skip the scan; see [Skipping a required scan](#skipping-a-required-scan) |

The `vulnerabilities-found` workflow output is `true` or `false` after a completed
comparison. Configure OSV exclusions with `osv-scanner.toml` or `scan-args`; each
revision's scanner configuration applies to its scan.

#### Skipping a required scan

Set `skip` to skip `scan-github-actions` or `dependency-scan` for pull requests
that cannot change what they scan, such as image tag bumps a deploy bot opens.
The job then reports as skipped under its usual check name
(`<caller job> / Scan GitHub Actions`, `<caller job> / Dependency Scan`), which
GitHub counts as passing for a required status check. A job-level `if:` on the
caller job does not work for required checks: GitHub then reports the check
under the caller job's name alone, so the required check never arrives. While
skipped, `vulnerabilities-found` is empty.

```yaml
jobs:
  dependency-scan:
    uses: tempoxyz/gh-actions/.github/workflows/dependency-scan.yml@<sha> # <tag>
    with:
      skip: ${{ github.event.pull_request.user.login == 'my-deploy-bot' && github.event.sender.login == 'my-deploy-bot' && github.event.pull_request.commits == 1 }}
```

Don't key the skip on the pull request's author alone: it stays the bot for the
pull request's whole life, so the scans would also skip after someone else pushes
to the bot's branch. `sender` (who triggered this run) runs the scans on anyone
else's push, and `commits == 1` keeps them running on a later bot push that sits
on top of someone else's commit. This fits bots that open each pull request with
one fresh commit. Skipping still trusts the bot's own changes, so use it only for
a bot whose token and output you trust.

Migration from `dependency-review.yml`: change the workflow path and required
status check names, remove old inputs/secrets, and remove `pull-requests: write`.
The old workflow defaulted to warning only; use `fail-on-vuln: false` to retain
that behavior. License policy, package deny lists, Scorecard, PR comments, and the
old action's JSON outputs are not carried over. Previously SHA-pinned callers
continue using the old implementation until their pins are updated.

### `reproducible-build`

Builds a repository's byte-deterministic binary using `scripts/reproducible-build.sh`, writes a sha256 file, and uploads it as a short-lived artifact.

```yaml
name: Reproducible Build

permissions: {}

on:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      ref:
        description: "Git ref (branch, tag, or full SHA) to build reproducibly"
        type: string
        required: false
        default: "main"

concurrency:
  group: reproducible-build-${{ github.ref }}-${{ github.event_name }}
  cancel-in-progress: ${{ github.event_name == 'push' }}

jobs:
  build:
    uses: tempoxyz/gh-actions/.github/workflows/reproducible-build.yml@main
    permissions:
      contents: read
    with:
      ref: ${{ inputs.ref }}
      binary-name: tempo
```

Caller workflows must grant `contents: read` so the reusable workflow can check out the repository being built.

Required input:

- `binary-name` — name of the binary produced in `out/`

Optional inputs:

- `ref` — Git ref to check out
- `target` (default: `x86_64-unknown-linux-gnu`)
- `build-script` (default: `./scripts/reproducible-build.sh`)
- `runs-on` (default: `depot-ubuntu-latest-16`)
- `retention-days` (default: `7`)

### `reproducible-image-verify`

Resolves one source commit, builds and pushes a candidate through Depot, rebuilds
without Docker cache on a separate GitHub-hosted runner, and compares the binary
extracted from the candidate's immutable image digest. A mismatch fails the run.
Verification covers the selected binary, not the complete container or an EIF.

Keep the Dockerfile, Bake target, and executable build script in the caller's
repository. The workflow checks out the requested source and overlays the listed
recipe files from a separate trusted commit. Include every recipe/helper needed
by both builds in `build-definition-paths`; paths must name regular files, not
directories or symlinks. The script must honor `NO_CACHE=1` and `VERSION`, and write
the binary at `rebuild-output`. Bake receives `SOURCE_DATE_EPOCH`, `GIT_SHA`, and
`VERSION` from the resolved source commit.

```yaml
jobs:
  verify:
    # Keep publishing restricted to an explicitly dispatched, trusted workflow.
    if: >-
      github.event_name == 'workflow_dispatch' &&
      github.repository == 'tempoxyz/zones' &&
      github.ref == 'refs/heads/main'
    uses: tempoxyz/gh-actions/.github/workflows/reproducible-image-verify.yml@main
    permissions:
      contents: read
      packages: write
      id-token: write
    with:
      ref: ${{ inputs.ref || github.sha }}
      build-definitions-sha: ${{ github.workflow_sha }}
      build-definition-paths: |
        .dockerignore
        docker/Dockerfile.reproducible
        docker/docker-bake.hcl
        scripts/reproducible-build.sh
      depot-project: 0c6tg19qsp
      candidate-repository: ghcr.io/tempoxyz/tempo-zone-repro
      bake-file: docker/docker-bake.hcl
      bake-target: tempo-zone-reproducible
      binary-path: /usr/local/bin/tempo-zone
      rebuild-output: out/tempo-zone
```

Pin the shared workflow to a reviewed full SHA in production. The caller controls
triggers, repository/branch restrictions, and permission grants. Use a dedicated
non-production GHCR repository; the workflow creates `run-<id>-<attempt>-<sha>`
tags. Depot must authorize the caller's OIDC identity, and the caller's token must
have access to that GHCR package. No additional secrets are required.

Optional inputs are `build-script` (default `scripts/reproducible-build.sh`),
`candidate-runner` (default `depot-ubuntu-latest-16`), `artifact-name` (default
`reproducible-candidate-binary-verification`), and `retention-days` (default `7`).
Choose distinct artifact names and candidate repositories for multiple calls in
one run. The clean rebuild always uses a fresh `ubuntu-latest` runner.

Outputs are `source-sha`, `candidate-image-digest`, `candidate-tag`, and
`binary-sha256`. Dependent jobs should run only when verification succeeds.
The JSON artifact records both checksums, the image digest, source commit, trusted
recipe commit, shared workflow commit, and comparison result. Download it and
check `binary_comparison_result == "success"` and
`depot_sha256 == clean_build_sha256`. Extraction failures and mismatches also
upload a diagnostic manifest; failures before the comparison job do not.

### `reproducible-eif-verify`

Builds an unsigned Nitro EIF through Depot and again without Docker cache on a
fresh GitHub-hosted runner. A third job runs `nitro-cli describe-eif` on both
uploaded EIFs, validates their CRCs, and requires identical PCR0/PCR1/PCR2.
The full-file SHA-256 values and `byte_identical` result are recorded separately:
EIF metadata can differ without changing the measured enclave payload.
This verifies build artifacts, not a deployed enclave or the EIF in a release image.

The caller owns the build recipes and supplies an immutable toolchain image
containing Nitro CLI, the guest kernel, NSM module, and bootstrap utilities. Both
builds and the comparison use that exact image digest. Toolchain reproducibility
itself is outside this comparison. An optional extra build input (for example,
genesis JSON) is downloaded independently in each build and must match a supplied
SHA-256. Builds that fetch a private dependency can get a read-only token from a
github-sts policy (`github-sts-policy`, `github-sts-scope`); its `job_workflow_ref`
claim names this workflow, so the policy must accept it. The token is minted just
before the build script runs with the longest lifetime the policy allows (at most
GitHub's one hour), and with a token the build step's timeout is the token's
remaining lifetime rather than the job's 90 minutes.

```yaml
jobs:
  verify-eif:
    if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'
    uses: tempoxyz/gh-actions/.github/workflows/reproducible-eif-verify.yml@main
    permissions:
      contents: read
      packages: read
      id-token: write
    with:
      ref: ${{ inputs.ref || github.sha }}
      build-definitions-sha: ${{ github.workflow_sha }}
      build-definition-paths: |
        .dockerignore
        docker/Dockerfile.reproducible
        scripts/reproducible-eif-build.sh
      build-script: scripts/reproducible-eif-build.sh
      eif-builder-image: ${{ inputs.eif_builder_image }} # image@sha256:<64 hex digits>
      build-input-url: ${{ inputs.genesis_url }}
      build-input-sha256: ${{ inputs.genesis_sha256 }}
      depot-project: your-depot-project
```

Pin the shared workflow to a reviewed full SHA. Restrict dispatch and recipe
selection to a trusted workflow. Source refs resolve once, and both builds overlay
the listed regular files from `build-definitions-sha`; include every build helper.
The caller needs read access to the toolchain registry and Depot OIDC authorization.

The executable build script receives these environment variables:

| Variable | Contract |
| --- | --- |
| `BUILD_BACKEND` | `depot` for the candidate, `docker` for the independent rebuild |
| `NO_CACHE` | `0` for Depot, `1` for the clean rebuild; the script must honor it |
| `DEPOT_PROJECT` | Caller-supplied Depot project |
| `GIT_SHA`, `SOURCE_DATE_EPOCH` | Resolved source commit and its commit timestamp |
| `EIF_BUILDER_IMAGE` | Toolchain pinned by registry digest |
| `BUILD_INPUT_FILE` | Absolute path to the verified downloaded input; empty without `build-input-url` |
| `BUILD_TARGET` | `build-target`, such as one of several EIFs a matrix of calls builds; empty without it |
| `GITHUB_STS_TOKEN` | Token from `github-sts-policy`, empty without it; pass it to builds only as a secret |
| `OUT_DIR` | Absolute output directory; write `enclave.eif` here |

Optional inputs are `candidate-runner` (default `depot-ubuntu-latest-16`),
`artifact-name` (default `reproducible-eif-verification`), and `retention-days`
(default `7`). Artifact names are `<prefix>`, `<prefix>-depot` and `<prefix>-docker`,
where `<prefix>` is `<artifact-name>-<build-target>`, or `<artifact-name>` without a
build target: `<prefix>-depot` and `<prefix>-docker` contain `enclave.eif` and
`call-id`, and `<prefix>` contains `manifest.json` and both raw Nitro descriptions.
A matrix of calls over `build-target` can share one `artifact-name`; otherwise use
distinct artifact names for multiple calls in one run. Each call writes a random
`call-id` (also `call_id` in the manifest) beside its EIFs, and the comparison
fails if an EIF artifact came from another call.

Require `comparison_result == "success"` in the manifest. It records source,
recipe and shared workflow revisions, the toolchain digest, input checksum, both
EIF checksums and PCR measurements. Build or comparison failures fail the workflow;
the comparison attempts to upload diagnostics even if one build failed.
Outputs are `source-sha`, `candidate-eif-sha256`, `rebuild-eif-sha256`, `pcr0`, `pcr1`,
and `pcr2`. Consume measurement outputs only after successful verification.

### `rust-lint`

Runs a common Rust lint set: `cargo clippy`, `cargo fmt`, `typos`, and `cargo deny`.
It composes the standalone component workflows from the same commit. All checks
run by default and can be enabled or disabled independently.

```yaml
name: Lint

on:
  push:
    branches: [main]
  pull_request:
  merge_group:

permissions: {}

jobs:
  lint:
    uses: tempoxyz/gh-actions/.github/workflows/rust-lint.yml@main
    permissions:
      contents: read
      id-token: write
```

Optional inputs:

- `run-clippy`, `run-fmt`, `run-typos`, `run-deny` (default: `true`) — enable each check independently
- `rust-toolchain` (default: `nightly`) — used for clippy and fmt
- `deny-rust-toolchain` (default: `stable`) — installed on the deny runner and used inside the cargo-deny container
- `clippy-flags` (default: `--all-targets --all-features --locked`)
- `fmt-flags` (default: `--all --check`)
- `deny-flags` (default: `--all-features`)
- `checkout-submodules` (default: `false`) — passed to clippy checkout only
- `clippy-runner`, `fmt-runner`, `typos-runner`, `deny-runner`, `timeout-minutes`

For individual checks, use [`rust-deny`](#rust-deny),
[`rust-fmt`, `rust-clippy`](#rust-fmt-and-rust-clippy), or [`rust-typos`](#rust-typos).

The deny action runs in Docker and manages its own Rust toolchain;
`deny-rust-toolchain` is forwarded to its `rust-version` input. Callers grant `contents: read`
for checkout and `id-token: write` for Harden Runner OIDC/STS authentication.
Pin production callers to a commit SHA (see [Versioning](#versioning)).

The `lint success` gate accepts explicitly disabled checks and fails on failures,
cancellations, or unexpected skips. If all four checks are disabled, only the
gate runs and succeeds.

Component jobs now appear as `<caller job> / clippy / clippy`,
`<caller job> / fmt / fmt`, `<caller job> / typos / typos`, and
`<caller job> / deny / cargo deny check`. Update required status checks that used
the previous component names when upgrading; the `lint success` gate name is unchanged.

### `rust-deny`

Runs `cargo deny check all` directly in a single job, with Secure runner,
checkout, Rust installation, and the cargo-deny container. It does not create
disabled lint jobs or a separate `lint success` gate.

```yaml
jobs:
  deny:
    uses: tempoxyz/gh-actions/.github/workflows/rust-deny.yml@main
    permissions:
      contents: read
      id-token: write
    with:
      rust-toolchain: nightly
```

Optional inputs:

- `rust-toolchain` (default: `stable`) — installed on the runner and used inside the cargo-deny container
- `flags` (default: `--all-features`) — additional flags passed to `cargo deny check all`
- `runner` (default: `ubuntu-latest`)
- `timeout-minutes` (default: `30`) — timeout for the cargo-deny job

The example explicitly selects nightly; omitting `with` uses stable. Callers must
grant both permissions shown above; no persistent StepSecurity API key is required.
Pin production callers to a commit SHA (see [Versioning](#versioning)). The job is
displayed as `<caller job> / cargo deny check`; callers upgrading from the delegated
workflow should update any required status checks that used its nested job names
or `lint success` gate.

### `rust-fmt` and `rust-clippy`

Run formatting or Clippy directly in a single job with Secure runner and no
aggregate gate. Clippy includes mold/sccache setup and warnings-as-errors policy.

```yaml
jobs:
  fmt:
    uses: tempoxyz/gh-actions/.github/workflows/rust-fmt.yml@main
    permissions:
      contents: read
      id-token: write
  clippy:
    uses: tempoxyz/gh-actions/.github/workflows/rust-clippy.yml@main
    permissions:
      contents: read
      id-token: write
```

Both accept `rust-toolchain` (default `nightly`), `runner` (default `ubuntu-latest`),
`timeout-minutes` (default `30`), and `flags`. Formatting defaults to `--all --check`;
Clippy defaults to `--all-targets --all-features --locked`. Clippy additionally accepts
`checkout-submodules` (default `"false"`). Use Linux runners supported by the shared
Harden Runner setup; Clippy's mold installer requires Linux.

Pin production callers to a commit SHA. Preserve existing cooldown prerequisites
with `needs`, explicitly carry over custom flags, and update required check names
if nesting changes them. Both permissions shown above are required for checkout
and STS authentication; no persistent StepSecurity API key is needed.

### `rust-typos`

Runs typos directly in a single job with Secure runner, checkout, an attested
release download, and inline typo annotations. It has no aggregate gate.

```yaml
jobs:
  typos:
    uses: tempoxyz/gh-actions/.github/workflows/rust-typos.yml@main
    permissions:
      contents: read
      id-token: write
```

Accepts `runner` (default `ubuntu-latest`) and `timeout-minutes` (default `30`).
The release installer supports Linux x86_64 and aarch64 runners. Pin production
callers to a commit SHA.

### `rust-build-binaries`

Builds one or more Rust binaries with `cargo build --locked --bin <binary> --profile <profile>` and uploads each binary as an artifact. Callers must commit an up-to-date `Cargo.lock`; the build fails if it is missing or dependency resolution would change it.

```yaml
name: Build binaries

on:
  workflow_dispatch:

permissions: {}

jobs:
  build:
    uses: tempoxyz/gh-actions/.github/workflows/rust-build-binaries.yml@main
    permissions:
      contents: read
    with:
      profile: release
      binaries: |
        api-server
        worker
        cli
```

Required input:

- `binaries` — newline-separated binary names to build and upload
- `profile` — Cargo build profile

Optional inputs:

- `rust-toolchain` (default: `stable`)
- `runs-on` (default: `depot-ubuntu-latest-16`)
- `checkout-submodules` (default: `false`)
- `artifact-path-template` (default: `target/{profile}/{binary}`)
- `retention-days` (default: `7`)
- `timeout-minutes` (default: `60`)

### `tempo-extension`

Builds a `tempo` CLI extension binary per target (`tempo <name>` runs the `tempo-<name>` binary the launcher installs from cli.tempo.xyz). With `publish: true` it also attests and cosign-signs each binary, signs the extension manifest with `tempo-sign` from [`wallet-rs`](https://github.com/tempoxyz/wallet-rs), and uploads the binaries, manifest, and optional `SKILL.md` to the R2 bucket behind cli.tempo.xyz. Versioned objects are immutable: they are written with a conditional `PutObject` (`If-None-Match: *`), and a rerun only succeeds if the existing object matches byte for byte. The `manifest.json` and `VERSION` latest pointers move last.

The caller's `build-command` writes one binary to `$EXTENSION_OUTPUT` and receives `EXTENSION_PACKAGE`, `EXTENSION_VERSION`, `EXTENSION_OS` (`linux`/`darwin`), `EXTENSION_ARCH` (`amd64`/`arm64`), and `EXTENSION_SUFFIX` (`<os>-<arch>`). Node.js and corepack are set up first, so pnpm comes from the caller's `packageManager` field.

```yaml
name: Release tempo api

on:
  workflow_dispatch:
    inputs:
      version:
        required: true
        type: string

permissions: {}

jobs:
  release:
    uses: tempoxyz/gh-actions/.github/workflows/tempo-extension.yml@<commit-sha>
    permissions:
      attestations: write
      contents: read
      id-token: write
    with:
      package: tempo-api
      version: ${{ inputs.version }}
      description: Sign in to the Tempo API and manage API keys
      build-command: pnpm package:cli
      skill-file: src/cli/SKILL.md
      publish: true
      cloudflare-sts-policy: tempo-cli-release
    secrets:
      RELEASE_SIGNING_KEY: ${{ secrets.RELEASE_SIGNING_KEY }}
```

Required inputs:

- `package` — extension binary name, `tempo-<name>`
- `version` — semver without a leading `v`
- `description` — one-line manifest description
- `build-command` — writes one target's binary to `$EXTENSION_OUTPUT`

Optional inputs:

- `publish` (default: `false`) — sign, attest, and upload; otherwise only build workflow artifacts
- `targets` (default: `linux-amd64 linux-arm64 darwin-amd64 darwin-arm64`)
- `ref` (default: the triggering commit)
- `install-command` (default: `pnpm install --frozen-lockfile`)
- `node-version` (default: `22`)
- `smoke-test-args` (default: `--version`) — run against binaries the build host can execute; empty skips
- `skill-file` — agent skill signed into the manifest and published as `SKILL.md`
- `environment` (default: `release`) — environment holding the secrets
- `base-url` (default: `https://cli.tempo.xyz/extensions`) and `bucket` (default: `tempo-cli`)
- `cloudflare-sts-policy` — [Cloudflare STS](https://github.com/tempoxyz/cloudflare-sts) trust policy that mints a short-lived R2 token for `bucket`; required when publishing
- `cloudflare-sts-account` (default: `prd`) — Cloudflare account alias that owns `bucket`

Publishing needs a `cloudflare-sts-policy` and one secret, `RELEASE_SIGNING_KEY`, in the caller's `environment` (default `release`). The publish job mints a bucket-scoped R2 token from Cloudflare STS just before uploading, derives its S3 credentials and account endpoint, and the action revokes the token when the job ends; no R2 credentials are stored. The caller's STS policy must match the `environment:<environment>` subject, grant `r2_read` and `r2_write` on `bucket`, and should pin `job_workflow_ref` to this workflow. The publish job reads `RELEASE_SIGNING_KEY` from the environment directly; GitHub does not pass environment secrets through a caller's `secrets:` block, which only forwards repository or organization secrets. Callers grant `attestations: write`, `contents: read`, and `id-token: write`, whether or not they publish, because GitHub checks every nested job's permissions up front. Each target's binary, checksum, SBOM, and cosign bundle are uploaded as the `<package>-<os>-<arch>` workflow artifact; to attach them to a GitHub release, download them in a caller job that needs this one.

### `cargo-update-pr`

Runs `cargo update` and opens or updates a pull request for `Cargo.lock`. By
default it applies a seven-day cooldown: Cargo resolves only crates.io releases
published at least `min-publish-age` ago, so the update does not pick versions
that the package firewall would still block. Two kinds of packages are held at
their locked version while everything else (including git dependencies) is
updated: locked versions newer than the cooldown that are not yanked (such as a
security fix added with an exception), and packages whose requirement only a
release newer than the cooldown can meet (for example, when every older
compatible version was yanked). The PR body lists held packages and why. The
cooldown needs Cargo 1.100 or newer, or nightly; the job fails on an older
toolchain instead of updating without it, so callers that pin an older stable
`rust-toolchain` must set `min-publish-age: ""`. The
branch push and PR use a short-lived GitHub App token minted via
[`github-sts`](actions/github-sts) — the built-in `GITHUB_TOKEN` is not
allowed to create pull requests.

```yaml
jobs:
  cargo-update-pr:
    uses: tempoxyz/gh-actions/.github/workflows/cargo-update-pr.yml@main
    permissions:
      contents: read
      id-token: write
```

The calling repository must carry a trust policy at
`.github/sts/cargo-update-pr.sts.yaml` that grants its own workflow
`contents: write` and `pull_requests: write`, for example:

```yaml
subject: repo:tempoxyz@<org-id>/<repo>@<repo-id>:ref:refs/heads/main
permissions:
  contents: write
  pull_requests: write
```

Optional inputs:

- `rust-toolchain` (default: `nightly`)
- `title` (default: `chore(deps): weekly cargo update`)
- `min-publish-age` (default: `7 days`; empty disables the cooldown)

### `auto-assign-pr`

Assigns newly opened or reopened pull requests to their author when the author is an internal collaborator.

```yaml
name: Auto Assign PR to Author

on:
  pull_request:
    types: [opened, reopened]

permissions:
  issues: write
  pull-requests: write

jobs:
  auto-assign:
    uses: tempoxyz/gh-actions/.github/workflows/auto-assign-pr.yml@main
```

Caller workflows must grant `issues: write` and `pull-requests: write`.

### `stale`

Marks pull requests (including drafts) with the `stale` label after 7 days of inactivity and closes them after another 3 days without activity by default, matching `tempoxyz/tempo`. Posts comments when marking and closing PRs, and processes up to 120 API operations per run. Issues are excluded.

The caller owns the schedule and repository guard:

```yaml
name: Close Stale PRs

on:
  schedule:
    - cron: "0 0 * * *" # daily at midnight UTC
  workflow_dispatch:

permissions: {}

jobs:
  stale:
    if: ${{ github.event_name != 'schedule' || github.repository == 'tempoxyz/tempo' }}
    uses: tempoxyz/gh-actions/.github/workflows/stale.yml@main
    permissions:
      actions: write
      id-token: write
      issues: write
      pull-requests: write
```

Replace `tempoxyz/tempo` with your repository. Caller jobs must grant `id-token: write` for the secure runner, `actions: write` so `actions/stale` can replace its `_state` cache when a run hits the operation cap, plus `issues: write` and `pull-requests: write` for labeling, commenting, and closing PRs. Pin the reusable workflow to a full commit SHA in production (see [Versioning](#versioning)).

Optional inputs:

- `days-before-pr-stale` (default: `7`) — days of inactivity before a PR is labeled stale; also used in the stale comment
- `days-before-pr-close` (default: `3`) — days after being labeled stale before a PR is closed
- `exempt-pr-labels` (default: none) — comma-separated labels that exempt a PR from being marked stale or closed, e.g. `dependencies` to leave Dependabot PRs alone (closing a single-dependency Dependabot PR makes Dependabot ignore that version)
