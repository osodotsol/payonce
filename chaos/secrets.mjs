import { StrKey } from "@stellar/stellar-sdk";

/** Throws if `text` holds the given secret, or anything else that is a valid Stellar secret key. */
export function assertNoSecret(text, secret) {
  // Looks from every S, so that a key inside a longer run of letters is found too.
  const seeds = [...text.matchAll(/(?=(S[A-Z2-7]{55}))/g)].some((m) => StrKey.isValidEd25519SecretSeed(m[1]));
  if ((secret && text.includes(secret)) || seeds) throw new Error("refusing to output: the text contains a secret key");
}
