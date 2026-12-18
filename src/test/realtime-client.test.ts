import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/realtime", () => ({
  publishEditorPresence: vi.fn(() => Promise.resolve({ ok: true })),
}));

import { publishEditorPresence } from "@/lib/realtime";
import { publishPresence, subscribeRealtime } from "@/lib/realtime/client";

class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  url: string;
  readyState = FakeEventSource.OPEN;
  closed = false;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
    if (typeof EventSource !== "undefined") {
      // Keep the numeric constants the module reads off the global constructor.
    }
  }

  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
}

const originalEventSource = globalThis.EventSource;

beforeEach(() => {
  vi.clearAllMocks();
  FakeEventSource.instances = [];
  Object.assign(FakeEventSource, { CONNECTING: 0, OPEN: 1, CLOSED: 2 });
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalEventSource) vi.stubGlobal("EventSource", originalEventSource);
});

describe("subscribeRealtime", () => {
  it("shares one stream per bot and delivers events to every subscriber", () => {
    const a = vi.fn();
    const b = vi.fn();
    const unsubA = subscribeRealtime("bot1", a);
    const unsubB = subscribeRealtime("bot1", b);

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]!.url).toBe("/api/realtime?botId=bot1");

    FakeEventSource.instances[0]!.onmessage!({
      data: JSON.stringify({ type: "presence", peers: [] }),
    });
    expect(a).toHaveBeenCalledWith({ type: "presence", peers: [] });
    expect(b).toHaveBeenCalledWith({ type: "presence", peers: [] });

    FakeEventSource.instances[0]!.onmessage!({ data: "not json" });
    expect(a).toHaveBeenCalledTimes(1);

    unsubA();
    expect(FakeEventSource.instances[0]!.closed).toBe(false);
    unsubB();
    expect(FakeEventSource.instances[0]!.closed).toBe(true);

    // A new subscriber opens a fresh stream after the room was dropped.
    subscribeRealtime("bot1", vi.fn());
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("drops a closed room so the next subscriber reconnects", () => {
    subscribeRealtime("bot2", vi.fn());
    const source = FakeEventSource.instances[0]!;
    source.readyState = FakeEventSource.CLOSED;
    source.onerror!();

    subscribeRealtime("bot2", vi.fn());
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("closes the dead stream and drops the room when the browser gives up", () => {
    subscribeRealtime("bot-closed", vi.fn());
    const source = FakeEventSource.instances[0]!;
    source.readyState = FakeEventSource.CLOSED;
    source.onerror!();

    expect(source.closed).toBe(true);
    subscribeRealtime("bot-closed", vi.fn());
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("keeps the room when the stream is still reconnecting", () => {
    subscribeRealtime("bot3", vi.fn());
    const source = FakeEventSource.instances[0]!;
    source.readyState = FakeEventSource.CONNECTING;
    source.onerror!();

    subscribeRealtime("bot3", vi.fn());
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("unsubscribes idempotently after the room is gone", () => {
    const unsub = subscribeRealtime("bot4", vi.fn());
    unsub();
    expect(() => unsub()).not.toThrow();
  });

  it("does nothing without a window (server rendering)", () => {
    vi.stubGlobal("window", undefined);
    const unsub = subscribeRealtime("bot5", vi.fn());
    expect(unsub).toBeTypeOf("function");
    expect(() => unsub()).not.toThrow();
    expect(() => publishPresence("bot5", { selection: [], pointer: null })).not.toThrow();
    expect(FakeEventSource.instances).toHaveLength(0);
  });
});

describe("publishPresence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("throttles updates and skips unchanged payloads", () => {
    publishPresence("bot1", { selection: ["a"], pointer: { x: 1, y: 2 } });
    publishPresence("bot1", { selection: ["a"], pointer: { x: 3, y: 4 } });
    expect(publishEditorPresence).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(publishEditorPresence).toHaveBeenCalledTimes(1);
    expect(vi.mocked(publishEditorPresence).mock.calls[0]![0]).toEqual({
      data: { botId: "bot1", selection: ["a"], pointer: { x: 3, y: 4 } },
    });

    publishPresence("bot1", { selection: ["a"], pointer: { x: 3, y: 4 } });
    vi.runAllTimers();
    expect(publishEditorPresence).toHaveBeenCalledTimes(1);

    publishPresence("bot1", { selection: [], pointer: null });
    vi.runAllTimers();
    expect(publishEditorPresence).toHaveBeenCalledTimes(2);
  });
});
