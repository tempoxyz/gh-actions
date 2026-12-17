const { isGitHubEnterpriseServer } = require("./github-server.cjs");

// GitHub organizations, by owner ID, whose workflows each Tempo token service
// accepts. Each list mirrors the service's own allowlist; keep them in sync:
//   github-sts                ALLOWED_ORG_IDS in tempoxyz/github-sts wrangler.exchange.prd.toml
//   cloudflare-sts            ALLOWED_ORG_IDS in tempoxyz/cloudflare-sts wrangler.exchange.prd.toml
//   docker-sts                githubIssuers in tempoxyz/docker-sts src/shared/github.ts
//   socket-sts                policies/*.yaml in tempoxyz/socket-sts
//   step-security-sts         policies/*.yaml in tempoxyz/step-security-sts
//   aegis                     GITHUB_OIDC_ORGS in tempoxyz/aegis server/src/auth.ts
//   slack-notifier            GITHUB_OWNER_IDS in tempoxyz/slack-notifier src/shared/trust.ts
//   cloudflare-deploy-broker  caller owners in tempoxyz/cloudflare-deploy-policies
const ORGS = {
  tempoxyz: "211589300",
  paradigmxyz: "97369466",
  "foundry-rs": "99892494",
  "alloy-rs": "128098468",
  bluealloy: "91291559",
  wevm: "109633172",
};
const OSS_ORGS = Object.values(ORGS);
const TEMPOXYZ = [ORGS.tempoxyz];

// Tempo's GitHub Enterprise Server organization (tempo).
const GHES_ORG_ID = "10";

const SERVICES = {
  "github-sts": { github: OSS_ORGS, ghes: true },
  "cloudflare-sts": { github: TEMPOXYZ, ghes: true },
  "docker-sts": { github: TEMPOXYZ, ghes: true },
  "socket-sts": { github: OSS_ORGS, ghes: true },
  "step-security-sts": { github: OSS_ORGS, ghes: true },
  aegis: { github: OSS_ORGS, ghes: true },
  "slack-notifier": { github: TEMPOXYZ, ghes: false },
  "cloudflare-deploy-broker": { github: TEMPOXYZ, ghes: true },
};

// Whether the service accepts this run's repository owner. A run without a
// usable GITHUB_REPOSITORY_OWNER_ID is let through, leaving the decision to
// the service as before.
function callerOrgAllowed(service, env = process.env) {
  const allowed = SERVICES[service];
  if (!allowed) throw new Error(`unknown token service: ${service}`);
  const ownerId = env.GITHUB_REPOSITORY_OWNER_ID || "";
  if (!/^[1-9][0-9]*$/.test(ownerId)) return true;
  if (isGitHubEnterpriseServer(env.GITHUB_SERVER_URL)) {
    return allowed.ghes && ownerId === GHES_ORG_ID;
  }
  return allowed.github.includes(ownerId);
}

function callerOrgMessage(service, env = process.env) {
  const owner = env.GITHUB_REPOSITORY_OWNER || "this repository's owner";
  return (
    `${service} does not accept workflows from ${owner} ` +
    `(owner ID ${env.GITHUB_REPOSITORY_OWNER_ID}), so no token was requested. ` +
    "Forks outside the organizations it serves cannot use this action."
  );
}

// Throws before any OIDC request when the service would refuse this run.
function requireCallerOrg(service, env = process.env) {
  if (!callerOrgAllowed(service, env)) throw new Error(callerOrgMessage(service, env));
}

module.exports = { GHES_ORG_ID, ORGS, SERVICES, callerOrgAllowed, callerOrgMessage, requireCallerOrg };
