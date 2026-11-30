function isGitHubEnterpriseServer(serverUrl) {
  const { hostname } = new URL(serverUrl || "https://github.com");
  return hostname !== "github.com" && !hostname.endsWith(".ghe.com");
}

module.exports = { isGitHubEnterpriseServer };
