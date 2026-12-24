const ACCOUNTS = ["dev", "prd", "infra", "slate-public"];

function isValidAccount(account) {
  return typeof account === "string" && ACCOUNTS.includes(account);
}

function validateAccount(account) {
  if (!isValidAccount(account)) {
    throw new Error(
      `account must be ${ACCOUNTS.slice(0, -1).join(", ")}, or ${ACCOUNTS[ACCOUNTS.length - 1]}`,
    );
  }
  return account;
}

module.exports = { ACCOUNTS, isValidAccount, validateAccount };
