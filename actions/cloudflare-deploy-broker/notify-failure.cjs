const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { input } = require("./github.cjs");

const login = /^(?=.{1,39}$)[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const repo = /^tempoxyz\/[a-z0-9._-]{1,100}$/i;
const positiveInteger = /^[1-9][0-9]*$/;

function failAction(error, operation) {
  console.error(error);
  process.exitCode = 1;
  if (input("notify-slack-on-failure").toLowerCase() === "false") return;

  // On a rerun this is the person who requested the rerun.
  const {
    GITHUB_TRIGGERING_ACTOR: actor,
    GITHUB_REPOSITORY: repository,
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
    GITHUB_SERVER_URL: server,
  } = process.env;
  if (
    !login.test(actor || "") ||
    !repo.test(repository || "") ||
    !positiveInteger.test(run || "") ||
    !positiveInteger.test(attempt || "") ||
    server !== "https://github.com"
  ) {
    return;
  }

  const url = `${server}/${repository}/actions/runs/${run}/attempts/${attempt}`;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name !== "GITHUB_OUTPUT" && !name.startsWith("NOTIFY_"),
    ),
  );
  const { error: notifyError, signal } = spawnSync(
    "bash",
    [path.join(__dirname, "../notify-slack/notify-slack.sh")],
    {
      stdio: "inherit",
      env: {
        ...env,
        NOTIFY_BEST_EFFORT: "true",
        NOTIFY_POLICY: "cloudflare-deploy-broker",
        NOTIFY_CHANNEL: `github:${actor}`,
        NOTIFY_TEXT: `Cloudflare ${operation} failed in ${repository}. <${url}|View failed run>`,
        NOTIFY_UNFURL_LINKS: "false",
        NOTIFY_UNFURL_MEDIA: "false",
      },
    },
  );
  if (notifyError || signal) {
    console.warn("::warning title=notify-slack::Could not run the Slack notifier");
  }
}

module.exports = { failAction };
