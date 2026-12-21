import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  existsSync: vi.fn(() => false),
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
  chmodSync: vi.fn(),
}));

vi.mock("node:fs", () => {
  const api = {
    existsSync: mocks.existsSync,
    mkdirSync: mocks.mkdirSync,
    readFileSync: mocks.readFileSync,
    writeFileSync: mocks.writeFileSync,
    chmodSync: mocks.chmodSync,
  };
  return { ...api, default: api };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  delete process.env["ANYCONSTRUCTOR_SECRET_KEY"];
});

afterEach(() => {
  delete process.env["ANYCONSTRUCTOR_SECRET_KEY"];
});

describe("secrets-crypto key file permissions", () => {
  it("creates the generated key owner-only through writeFileSecure", async () => {
    // Older versions wrote the key with writeFileSync({ mode }), which never
    // chmods an already-existing world-readable file; writeFileSecure does.
    const { encryptSecret } = await import("@/lib/secrets-crypto.server");
    const payload = encryptSecret("secret-value");
    expect(payload).not.toContain("secret-value");
    const keyFile = expect.stringMatching(/[\\/]\.secret-key$/);
    expect(mocks.mkdirSync).toHaveBeenCalled();
    expect(mocks.writeFileSync).toHaveBeenCalledWith(
      keyFile,
      expect.stringMatching(/^[0-9a-f]{64}$/),
      { encoding: "utf8", mode: 0o600 },
    );
    expect(mocks.chmodSync).toHaveBeenCalledWith(keyFile, 0o600);
  });
});
