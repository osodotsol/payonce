// Look at an account's past payments: `import { checkAccount } from "payonce/check-account"`. Reads Horizon only,
// signs nothing, and shares nothing with the payment engine. The code is the ledger audit's (chaos/audit/).

export { CheckAccountInput, checkAccount, checkAccountLines } from "../../../chaos/audit/check-account.mjs";
export type { AccountCheck, CheckAccountOptions, Network, PossibleDuplicate } from "../../../chaos/audit/check-account.mjs";
