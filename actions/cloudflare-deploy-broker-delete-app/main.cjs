const { databaseIds, namespaceIds } = require("../cloudflare-deploy-broker/kv-output.cjs");
const { failAction } = require("../cloudflare-deploy-broker/notify-failure.cjs");
const {
  brokerAudience,
  brokerEndpoint,
} = require("../cloudflare-deploy-broker/endpoint.cjs");
const {
  brokerFailureMessage,
} = require("../cloudflare-deploy-broker/error.cjs");
const {
  input,
  oidc,
  output,
  required,
  requiredInput,
  valid,
} = require("../cloudflare-deploy-broker/github.cjs");
const { requireCallerOrg } = require("../caller-org.cjs");
const { request } = require("../cloudflare-deploy-broker/request.cjs");
const { requestDeployment } = require("../cloudflare-deploy-broker/retry.cjs");

async function main() {
  requireCallerOrg("cloudflare-deploy-broker");
  const deploymentId = requiredInput("deployment-id", /^[a-z][a-z0-9-]{0,62}$/);
  const accountId = requiredInput("account-id", /^[0-9a-f]{32}$/);
  const workerName = requiredInput(
    "worker-name",
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
  );
  const workerTag = input("worker-tag");
  if (workerTag !== "") valid("worker-tag", workerTag, /^[0-9a-f]{32}$/);
  const deleteOwnedKv = valid("delete-owned-kv", input("delete-owned-kv") || "false", /^(true|false)$/);
  const deleteOwnedD1 = valid("delete-owned-d1", input("delete-owned-d1") || "false", /^(true|false)$/);
  if ((deleteOwnedKv === "true" || deleteOwnedD1 === "true") && !workerTag) {
    throw new Error("Resource teardown requires an immutable worker-tag");
  }
  const runId = required("GITHUB_RUN_ID", /^[1-9][0-9]{0,19}$/);
  const commitSha = required("GITHUB_SHA", /^[0-9a-f]{40}$/);
  const host = input("host");
  const endpoint = brokerEndpoint(host);
  const audience = brokerAudience(host);
  const payload = JSON.stringify({
    ...(deleteOwnedKv === "true" ? { deleteOwnedKv: true } : {}),
    ...(deleteOwnedD1 === "true" ? { deleteOwnedD1: true } : {}),
    operation: "delete-script",
    deploymentId,
    accountId,
    workerName,
    commitSha,
    runId,
    ...(workerTag === "" ? {} : { workerTag }),
  });

  const { response, result } = await requestDeployment(async () => {
    const bearer = await oidc(audience);
    return request(
      new URL("/v1/deploy", endpoint),
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearer}`,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          "user-agent": "tempoxyz-cloudflare-deploy-broker-action",
        },
      },
      payload,
    );
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(brokerFailureMessage("cleanup", response.status, result));
  }
  if (
    typeof result.operationId !== "string" ||
    /[\r\n]/.test(result.operationId) ||
    typeof result.workerName !== "string" ||
    /[\r\n]/.test(result.workerName) ||
    typeof result.deleted !== "boolean"
  ) {
    throw new Error("Broker response did not contain a valid cleanup result");
  }
  output("deleted-kv-namespace-ids", namespaceIds(result.deletedKv));
  output("deleted-d1-database-ids", databaseIds(result.deletedD1));
  output("operation-id", result.operationId);
  output("worker-name", result.workerName);
  output("deleted", String(result.deleted));
  console.log(
    result.deleted
      ? `Deleted ${result.workerName}`
      : `${result.workerName} was already absent`,
  );
}

main().catch((error) => failAction(error, "app deletion"));
