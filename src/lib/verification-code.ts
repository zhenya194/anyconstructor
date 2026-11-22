// Email confirmation codes — pure rules shared by the server layer, the UI and tests.

/** A login/signup code is six characters: uppercase Latin letters and digits. */
export const EMAIL_CODE_LENGTH = 6;

/** A confirmation code stays valid for ten minutes after it was issued. */
export const EMAIL_CODE_TTL_MS = 10 * 60_000;

/** How many wrong guesses a single challenge tolerates before it is burnt. */
export const EMAIL_CODE_ATTEMPT_LIMIT = 5;

/** The alphabet excludes look-alike characters? No — A-Z0-9 as requested. */
export const EMAIL_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const CODE_PATTERN = new RegExp(`^[A-Z0-9]{${EMAIL_CODE_LENGTH}}$`);

/**
 * Normalizes user input: uppercases and strips spaces/dashes so a code pasted
 * as "ab12-cd" still matches. Truncates to the code length.
 */
export function normalizeVerificationCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, EMAIL_CODE_LENGTH);
}

/** True when the value is exactly six uppercase Latin letters/digits. */
export function isValidVerificationCode(value: string): boolean {
  return CODE_PATTERN.test(value);
}

/** Picks one code character from `randomInt(n)` (crypto-backed on the server). */
export function createVerificationCode(randomInt: (max: number) => number): string {
  let code = "";
  for (let i = 0; i < EMAIL_CODE_LENGTH; i++) {
    code += EMAIL_CODE_ALPHABET[randomInt(EMAIL_CODE_ALPHABET.length)];
  }
  return code;
}
