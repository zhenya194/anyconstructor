import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { callbackPayload } from "@/lib/flow/callback";
import { localizeServerError } from "@/lib/i18n/localize-error";
import { REVIEW_COPY, reviewCopy } from "@/lib/i18n/review-copy";
import { hostingCopy } from "@/lib/i18n/hosting-copy";
import { en } from "@/lib/i18n/locales/en";
import { ru } from "@/lib/i18n/locales/ru";
import { appError } from "@/lib/errors";
import type { Translation } from "@/lib/i18n/types";

describe("reviewCopy", () => {
  it("exposes copy for every locale and every admin string", () => {
    for (const [locale, copy] of Object.entries(REVIEW_COPY)) {
      expect(copy.pending, locale).toBeTruthy();
      expect(copy.submittedForReview, locale).toBeTruthy();
      expect(copy.admin.title, locale).toBeTruthy();
      expect(copy.admin.pendingCount(3), locale).toContain("3");
      expect(reviewCopy(locale)).toBe(copy);
    }
    expect(reviewCopy("xx")).toBe(REVIEW_COPY.en);
    expect(reviewCopy(null)).toBe(REVIEW_COPY.en);
    expect(reviewCopy(undefined)).toBe(REVIEW_COPY.en);
  });
});

describe("hostingCopy", () => {
  it("returns Russian for ru and English for everything else", () => {
    expect(hostingCopy("ru").modeLabel).toBe("Доставка обновлений");
    expect(hostingCopy("de").modeLabel).toBe("Update delivery");
    expect(hostingCopy(null).modeLabel).toBe("Update delivery");
    expect(hostingCopy("ru").restarts(2)).toContain("2");
    expect(hostingCopy("en").restarts(5)).toContain("5");
  });
});

describe("callbackPayload", () => {
  it("keeps short values untouched", () => {
    expect(callbackPayload("vote:yes")).toBe("vote:yes");
    expect(callbackPayload("a".repeat(64))).toBe("a".repeat(64));
  });

  it("truncates long values and appends a stable hash", () => {
    const long = "x".repeat(80);
    const first = callbackPayload(long);
    expect(new TextEncoder().encode(first).length).toBeLessThanOrEqual(64);
    expect(first).toMatch(/-[0-9a-f]{8}$/);
    expect(callbackPayload(long)).toBe(first);
  });

  it("distinguishes long values that share a prefix", () => {
    const head = "y".repeat(60);
    expect(callbackPayload(`${head}one`)).not.toBe(callbackPayload(`${head}two`));
  });

  it("never splits a multi-byte character at the byte budget", () => {
    const value = `${"й".repeat(40)}${"z".repeat(20)}`;
    const result = callbackPayload(value);
    expect(result).not.toContain("\uFFFD");
    expect(new TextEncoder().encode(result).length).toBeLessThanOrEqual(64);
    expect(result.startsWith("й")).toBe(true);
  });
});

describe("localizeServerError", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("maps a plain string code", () => {
    expect(localizeServerError(appError("unauthorized"), en)).toBe(en.errors.unauthorized);
  });

  it("formats numeric params for function entries", () => {
    expect(localizeServerError(appError("rateLimited", 30), en)).toBe(en.errors.rateLimited(30));
    expect(localizeServerError(appError("rateLimited", 120), en)).toBe(en.errors.rateLimited(120));
  });

  it("passes non-numeric params through as strings for function entries", () => {
    expect(localizeServerError(appError("rateLimited", "abc"), en)).toBe(
      en.errors.rateLimited("abc" as never),
    );
  });

  it("falls back to the generic message for foreign errors", () => {
    expect(localizeServerError(new Error("boom"), en)).toBe(en.errors.generic);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("falls back for unknown codes", () => {
    expect(localizeServerError(appError("notARealCode"), en)).toBe(en.errors.generic);
  });

  it("falls back when the formatter returns a non-string or throws", () => {
    const base = en.errors as unknown as Record<string, unknown>;
    const nonString = {
      ...en,
      errors: { ...en.errors, weird: () => undefined },
    } as unknown as Translation;
    expect(localizeServerError(appError("weird"), nonString)).toBe(en.errors.generic);

    const throwing = {
      ...en,
      errors: {
        ...en.errors,
        broken: () => {
          throw new Error("bad");
        },
      },
    } as unknown as Translation;
    expect(localizeServerError(appError("broken"), throwing)).toBe(en.errors.generic);
    expect(base).toBeDefined();
  });

  it("works with a non-English translation", () => {
    expect(localizeServerError(appError("unauthorized"), ru)).toBe(ru.errors.unauthorized);
  });
});

describe("secrets crypto", () => {
  const ENV_KEY = "ANYCONSTRUCTOR_SECRET_KEY";
  const originalCwd = process.cwd();
  let workDir = "";

  beforeEach(() => {
    workDir = mkdtempSync(path.join(os.tmpdir(), "bf-crypto-"));
    process.chdir(workDir);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    process.chdir(originalCwd);
    rmSync(workDir, { recursive: true, force: true });
  });

  it("round-trips a value with an env-provided key and rejects tampering", async () => {
    vi.stubEnv(ENV_KEY, "unit-test-key");
    // @ts-expect-error - cache-busting query keeps each key-source case isolated
    const { encryptSecret, decryptSecret } = await import("@/lib/secrets-crypto.server?case=env");

    const sealed = encryptSecret("hunter2");
    expect(sealed).not.toContain("hunter2");
    expect(decryptSecret(sealed)).toBe("hunter2");

    const raw = Buffer.from(sealed, "base64");
    raw[raw.length - 1] = raw[raw.length - 1]! ^ 0xff;
    expect(() => decryptSecret(raw.toString("base64"))).toThrow();
    expect(() => decryptSecret("short")).toThrow("Malformed secret payload");
  });

  it("generates and reuses a key file when no env key is set", async () => {
    vi.stubEnv(ENV_KEY, "");
    // @ts-expect-error - cache-busting query keeps each key-source case isolated
    const { encryptSecret, decryptSecret } = await import("@/lib/secrets-crypto.server?case=gen");
    const sealed = encryptSecret("value");
    expect(decryptSecret(sealed)).toBe("value");

    const keyFile = path.join(workDir, "data", ".secret-key");
    expect(existsSync(keyFile)).toBe(true);
    expect(readFileSync(keyFile, "utf8")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reads an existing valid key file", async () => {
    vi.stubEnv(ENV_KEY, "");
    const keyFile = path.join(workDir, "data", ".secret-key");
    mkdirSync(path.dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, "a".repeat(64));
    // @ts-expect-error - cache-busting query keeps each key-source case isolated
    const { encryptSecret, decryptSecret } = await import("@/lib/secrets-crypto.server?case=file");
    expect(decryptSecret(encryptSecret("x"))).toBe("x");
  });

  it("fails loudly on a corrupt key file", async () => {
    vi.stubEnv(ENV_KEY, "");
    const keyFile = path.join(workDir, "data", ".secret-key");
    mkdirSync(path.dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, "not-a-key");
    // @ts-expect-error - cache-busting query keeps each key-source case isolated
    const { encryptSecret } = await import("@/lib/secrets-crypto.server?case=corrupt");
    expect(() => encryptSecret("x")).toThrow(/unreadable/);
  });
});
