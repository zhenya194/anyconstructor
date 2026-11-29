import { describe, expect, it } from "vitest";

import {
  LOGIN_EMAIL_LIMIT,
  LOGIN_IP_LIMIT,
  nextRateDecision,
  SIGNUP_IP_LIMIT,
} from "@/lib/auth-rate";

const NOW = 1_700_000_000_000;

describe("nextRateDecision", () => {
  it("starts a fresh window on the first attempt", () => {
    const d = nextRateDecision(undefined, NOW, LOGIN_EMAIL_LIMIT);
    expect(d.blocked).toBe(false);
    expect(d.state).toEqual({ attempts: 1, windowStart: NOW });
  });

  it("increments while under the cap", () => {
    let state = { attempts: 1, windowStart: NOW };
    for (let i = 2; i <= LOGIN_EMAIL_LIMIT.max; i++) {
      const d = nextRateDecision(state, NOW + i, LOGIN_EMAIL_LIMIT);
      expect(d.blocked).toBe(false);
      expect(d.state.attempts).toBe(i);
      state = d.state;
    }
  });

  it("blocks once attempts reach the max without incrementing further", () => {
    const atCap = { attempts: LOGIN_EMAIL_LIMIT.max, windowStart: NOW };
    const d = nextRateDecision(atCap, NOW + 1000, LOGIN_EMAIL_LIMIT);
    expect(d.blocked).toBe(true);
    expect(d.state).toEqual(atCap);
    expect(d.retryAfterMs).toBe((LOGIN_EMAIL_LIMIT.cooldownMs ?? 0) - 1000);
  });

  it("starts the 15-second pause when the fifth attempt is recorded", () => {
    const d = nextRateDecision(
      { attempts: LOGIN_EMAIL_LIMIT.max - 1, windowStart: NOW - 60_000 },
      NOW,
      LOGIN_EMAIL_LIMIT,
    );
    expect(d.blocked).toBe(false);
    expect(d.state).toEqual({ attempts: LOGIN_EMAIL_LIMIT.max, windowStart: NOW });
  });

  it("resets the streak once the short pause elapses", () => {
    const atCap = { attempts: LOGIN_EMAIL_LIMIT.max, windowStart: NOW };
    const after = NOW + (LOGIN_EMAIL_LIMIT.cooldownMs ?? 0);
    const d = nextRateDecision(atCap, after, LOGIN_EMAIL_LIMIT);
    expect(d.blocked).toBe(false);
    expect(d.state).toEqual({ attempts: 1, windowStart: after });
  });

  it("resets the window after it expires", () => {
    const expired = {
      attempts: LOGIN_EMAIL_LIMIT.max,
      windowStart: NOW,
    };
    const later = NOW + LOGIN_EMAIL_LIMIT.windowMs;
    const d = nextRateDecision(expired, later, LOGIN_EMAIL_LIMIT);
    expect(d.blocked).toBe(false);
    expect(d.state).toEqual({ attempts: 1, windowStart: later });
  });

  it("uses independent rules for IP vs email vs signup", () => {
    expect(LOGIN_IP_LIMIT.max).toBeGreaterThan(LOGIN_EMAIL_LIMIT.max);
    expect(LOGIN_IP_LIMIT.cooldownMs).toBe(15_000);
    expect(SIGNUP_IP_LIMIT.windowMs).toBeGreaterThan(LOGIN_EMAIL_LIMIT.windowMs);
    const ipBlocked = nextRateDecision(
      { attempts: LOGIN_IP_LIMIT.max, windowStart: NOW },
      NOW + 1,
      LOGIN_IP_LIMIT,
    );
    expect(ipBlocked.blocked).toBe(true);
    // Same attempt count under the looser IP rule is still open when below its max.
    const open = nextRateDecision(
      { attempts: LOGIN_EMAIL_LIMIT.max, windowStart: NOW },
      NOW + 1,
      LOGIN_IP_LIMIT,
    );
    expect(open.blocked).toBe(false);
  });
});
