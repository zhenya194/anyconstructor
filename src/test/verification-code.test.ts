import { describe, expect, it } from "vitest";
import {
  createVerificationCode,
  EMAIL_CODE_LENGTH,
  isValidVerificationCode,
  normalizeVerificationCode,
} from "../lib/verification-code";

describe("email confirmation codes", () => {
  it("generates six uppercase letters and digits", () => {
    const code = createVerificationCode((max) => max - 1);
    expect(code).toHaveLength(EMAIL_CODE_LENGTH);
    expect(isValidVerificationCode(code)).toBe(true);
  });

  it("accepts only the exact alphabet and length", () => {
    expect(isValidVerificationCode("AB12CD")).toBe(true);
    expect(isValidVerificationCode("ab12cd")).toBe(false);
    expect(isValidVerificationCode("AB12C")).toBe(false);
    expect(isValidVerificationCode("AB12CDE")).toBe(false);
    expect(isValidVerificationCode("AB12C!")).toBe(false);
  });

  it("normalizes pasted input", () => {
    expect(normalizeVerificationCode(" ab12-cd ")).toBe("AB12CD");
    expect(normalizeVerificationCode("ab12cd777")).toBe("AB12CD");
  });
});
