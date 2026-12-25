// Safe for the browser: nothing here reads a file.
export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const accountUrl = (id: string) => `https://stellar.expert/explorer/testnet/account/${id}`;
