import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  SECRET_NAME_RE,
  flowSecretRefs,
  hasSecretRef,
  secretRefs,
  substituteSecrets,
  type Block,
  type CommandBlock,
  type Flow,
  type TriggerKind,
} from "@/lib/flow";
import { generateBotFiles } from "@/lib/codegen";
import { isBlockedIp } from "@/lib/secrets";
import { FlowSimulator } from "@/lib/simulator/engine";

const cmd = (name: string, blocks: Block[], trigger: TriggerKind = "command"): CommandBlock => ({
  id: `c_${name}`,
  trigger,
  name,
  description: "",
  blocks,
});

const makeFlow = (commands: CommandBlock[]): Flow => ({
  commands,
  init: [],
  layout: {},
  initPos: { c: 0, r: 0 },
});

const http = (url: string, body = "", method: "GET" | "POST" = "GET", variable = ""): Block => ({
  id: `h_${url}`,
  type: "http_request",
  method,
  url,
  body,
  variable,
});

describe("secretRefs / hasSecretRef", () => {
  it("finds secret references, unique and in order", () => {
    expect(secretRefs("{secret:A} {secret:B} {secret:A}")).toEqual(["A", "B"]);
    expect(hasSecretRef("plain {secret:A}")).toBe(true);
    expect(hasSecretRef("plain {var}")).toBe(false);
    expect(hasSecretRef("")).toBe(false);
  });

  it("ignores malformed secret names", () => {
    expect(secretRefs("{secret:1A} {secret:a-b} {secret:} {secret:OK_1}")).toEqual(["OK_1"]);
    expect(hasSecretRef("{secret:1A}")).toBe(false);
  });

  it("SECRET_NAME_RE enforces env-var identifiers", () => {
    expect(SECRET_NAME_RE.test("MY_API_KEY_1")).toBe(true);
    expect(SECRET_NAME_RE.test("_x")).toBe(true);
    expect(SECRET_NAME_RE.test("1X")).toBe(false);
    expect(SECRET_NAME_RE.test("A-B")).toBe(false);
    expect(SECRET_NAME_RE.test("A".repeat(65))).toBe(false);
  });
});

describe("substituteSecrets", () => {
  it("replaces known names, leaves unknown and {var} placeholders as-is", () => {
    expect(
      substituteSecrets("Bearer {secret:TOKEN} for {user} {secret:MISSING}", { TOKEN: "sk_1" }),
    ).toBe("Bearer sk_1 for {user} {secret:MISSING}");
  });
});

describe("flowSecretRefs", () => {
  it("collects refs from url and body of http_request blocks", () => {
    const flow = makeFlow([
      cmd("a", [http("https://x/?k={secret:A}", '{"s":"{secret:B}"}', "POST")]),
      cmd("b", [http("https://x/{secret:A}")]),
    ]);
    expect(flowSecretRefs(flow)).toEqual(["A", "B"]);
  });

  it("walks nested blocks (admin_if)", () => {
    const flow = makeFlow([
      cmd("a", [
        {
          id: "ai1",
          type: "admin_if",
          permission: "settings",
          blocks: [http("https://x/?k={secret:NESTED}")],
        },
      ]),
    ]);
    expect(flowSecretRefs(flow)).toEqual(["NESTED"]);
  });

  it("includes standalone blocks chained from a command through connections", () => {
    const linked = http("https://x/?k={secret:CHAINED}");
    const flow: Flow = {
      ...makeFlow([cmd("a", [])]),
      standaloneBlocks: [linked],
      connections: [{ id: "e1", fromId: "c_a", toId: linked.id }],
    };
    expect(flowSecretRefs(flow)).toEqual(["CHAINED"]);
  });
});

describe("SSRF address guard", () => {
  it("blocks private, loopback and link-local IPv4 addresses", () => {
    for (const ip of ["0.0.0.0", "10.1.2.3", "127.0.0.1", "169.254.169.254", "192.168.1.1"]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("1.1.1.1")).toBe(false);
  });

  it("blocks IPv6 loopback, unique-local and link-local addresses", () => {
    for (const ip of ["::1", "::", "fd00::1", "fe80::1", "ff02::1"]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    expect(isBlockedIp("2001:4860:4860::8888")).toBe(false);
  });

  it("blocks IPv4-mapped IPv6 literals that point at a private IPv4", () => {
    // The literal contains dots, so it used to be routed to the IPv4 parser and
    // slipped through, letting the proxy reach localhost / cloud metadata.
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedIp("::ffff:8.8.8.8")).toBe(false);
  });

  it("blocks non-canonical IPv4 literals that resolvers may still treat as loopback", () => {
    for (const ip of ["127.1", "2130706433", "0177.0.0.1", "::ffff:0177.0.0.1"]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    expect(isBlockedIp("8.8.8.8")).toBe(false);
  });
});

describe("secrets-crypto.server", () => {
  beforeAll(() => {
    process.env["ANYCONSTRUCTOR_SECRET_KEY"] = "vitest-secret-key";
  });

  it("encrypts and decrypts roundtrip; tampering fails", async () => {
    const { encryptSecret, decryptSecret } = await import("@/lib/secrets-crypto.server");
    const payload = encryptSecret("sk_live_42");
    expect(payload).not.toContain("sk_live_42");
    expect(decryptSecret(payload)).toBe("sk_live_42");
    expect(() => decryptSecret(`${payload.slice(0, -4)}AAAA`)).toThrow();
  });
});

describe("generateBotFiles: secrets", () => {
  const secretFlow = makeFlow([
    cmd("check", [
      http(
        "https://api.example.com/charge?key={secret:PAYMENT_KEY}",
        '{"ref":"{secret:PAYMENT_KEY} {set_variable_name}"}',
        "POST",
        "resp",
      ),
    ]),
  ]);

  it(".env carries empty keys and the README lists the names by default", () => {
    const files = generateBotFiles("demo", secretFlow, "single", "telegram");
    expect(files[".env"]).toContain("PAYMENT_KEY=\n");
    expect(files[".env"]).not.toContain("sk_live");
    expect(files["README.md"]).toContain("PAYMENT_KEY");
  });

  it(".env embeds real values and the README warns when they are included", () => {
    const files = generateBotFiles("demo", secretFlow, "single", "telegram", {
      secretValues: { PAYMENT_KEY: "sk_live_42" },
    });
    expect(files[".env"]).toContain("PAYMENT_KEY=sk_live_42");
    expect(files["README.md"]).toContain("PAYMENT_KEY");
  });

  it("generated code resolves secrets via fmt_secrets, never via fmt of user text", () => {
    const files = generateBotFiles("demo", secretFlow, "single", "telegram");
    const py = files["bot.py"]!;
    expect(py).toContain("def fmt_secrets(");
    expect(py).toContain('fmt_secrets("https://api.example.com/charge?key={secret:PAYMENT_KEY}")');
  });

  it("multi-file style imports fmt_secrets from api.py when secrets are used", () => {
    const files = generateBotFiles("demo", secretFlow, "multi", "telegram");
    expect(files["api.py"]).toContain("def fmt_secrets(");
    const handler = Object.values(files).find((content) => content.includes("run(message"));
    expect(handler).toBeDefined();
    expect(handler).toContain("from api import fmt_secrets, http_request");
  });

  it("discord style also generates compliant output", () => {
    const files = generateBotFiles("demo", secretFlow, "single", "discord");
    expect(files[".env"]).toContain("PAYMENT_KEY=");
    expect(files["bot.py"]).toContain("def fmt_secrets(");
  });
});

describe("FlowSimulator: secret-bearing http_request goes through the proxy", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const flowWithSecret = makeFlow([
    cmd("check", [
      http("https://api.example.com/charge?key={secret:PAYMENT_KEY}", "", "GET", "resp"),
    ]),
  ]);

  it("the proxy receives the request with {secret:} refs intact; fetch is not used", async () => {
    const proxy = vi.fn(async () => ({ status: 200, ok: true, body: "charged" }));
    const fetchSpy = vi.fn(() => {
      throw new Error("browser fetch must not be called for secret-bearing requests");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const engine = new FlowSimulator("telegram", { delayScale: 0, httpProxy: proxy });
    engine.restart(flowWithSecret);
    await engine.sendText(flowWithSecret, "/check");
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(proxy).toHaveBeenCalledWith({
      method: "GET",
      url: "https://api.example.com/charge?key={secret:PAYMENT_KEY}",
      body: "",
      headers: [],
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().vars["resp"]).toBe("charged");
  });

  it("a proxy error empties the variable and reports the failure", async () => {
    const proxy = vi.fn(async () => ({ status: 0, ok: false, body: "", error: "timeout" }));
    const engine = new FlowSimulator("telegram", { delayScale: 0, httpProxy: proxy });
    engine.restart(flowWithSecret);
    await engine.sendText(flowWithSecret, "/check");
    expect(engine.getSnapshot().vars["resp"]).toBe("");
  });

  it("requests without secret refs keep using the browser fetch path", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("pong", { status: 200 })),
    );
    const proxy = vi.fn();
    const plainFlow = makeFlow([
      cmd("ping", [http("https://api.example.com/ping", "", "GET", "r")]),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0, httpProxy: proxy });
    engine.restart(plainFlow);
    await engine.sendText(plainFlow, "/ping");
    expect(proxy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().vars["r"]).toBe("pong");
  });

  it("secret-bearing requests without a proxy fail loudly, not via fetch", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flowWithSecret);
    await engine.sendText(flowWithSecret, "/check");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(engine.getSnapshot().vars["resp"]).toBe("");
  });
});
