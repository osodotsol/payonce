// Safe for the browser: nothing here reads a file.
export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const accountUrl = (id: string) => `https://stellar.expert/explorer/testnet/account/${id}`;
/** The pages of our recorded runs. Their old addresses under /explorer/ still lead here (next.config.ts). */
export const runUrl = (run: string, scenario?: string) => `/app/runs/${run}/${scenario ? `${scenario}/` : ""}`;
// TODO(M5): the repo is not public yet, so this link and those to files in it give a 404 to visitors.
export const REPO = "https://github.com/osodotsol/payonce";
export const TESTS = `${REPO}/tree/main/packages/payonce/test`;
/** The hero's photo. Licence and changes: docs/CREDITS.md. */
export const PHOTO = { by: "Markus Spiske", url: "https://www.pexels.com/photo/night-dark-train-long-exposure-92082/" };
