import { describe, expect, it } from "vitest";
import { filterBots, type BotPlatformFilter } from "../lib/bots";

describe("filterBots helper", () => {
  const sampleBots = [
    {
      id: "1",
      user_id: "u1",
      name: "Support Assistant",
      platform: "telegram",
      username: "support_bot",
      flow: {},
      is_active: true,
      created_at: "2026-01-01",
    },
    {
      id: "2",
      user_id: "u1",
      name: "Moderation Bot",
      platform: "discord",
      username: "mod_bot",
      flow: {},
      is_active: true,
      created_at: "2026-01-02",
    },
    {
      id: "3",
      user_id: "u1",
      name: "Telegram Shop",
      platform: "telegram",
      username: "shop_bot",
      flow: {},
      is_active: false,
      created_at: "2026-01-03",
    },
    {
      id: "4",
      user_id: "u1",
      name: "Music Discord",
      platform: "discord",
      username: null,
      flow: {},
      is_active: true,
      created_at: "2026-01-04",
    },
  ];

  it("returns all bots when no filter or default filter is applied", () => {
    expect(filterBots(sampleBots)).toHaveLength(4);
    expect(filterBots(sampleBots, {})).toHaveLength(4);
    expect(filterBots(sampleBots, { platform: "all", search: "" })).toHaveLength(4);
  });

  it("filters bots by search term (case-insensitive and trimmed)", () => {
    const res1 = filterBots(sampleBots, { search: "support" });
    expect(res1.map((b) => b.name)).toEqual(["Support Assistant"]);

    const res2 = filterBots(sampleBots, { search: "  BOT  " });
    expect(res2.map((b) => b.name)).toEqual(["Moderation Bot"]);

    const res3 = filterBots(sampleBots, { search: "o" });
    expect(res3.map((b) => b.name)).toEqual([
      "Support Assistant",
      "Moderation Bot",
      "Telegram Shop",
      "Music Discord",
    ]);
  });

  it("filters bots by platform", () => {
    const tgBots = filterBots(sampleBots, { platform: "telegram" });
    expect(tgBots.map((b) => b.name)).toEqual(["Support Assistant", "Telegram Shop"]);

    const dcBots = filterBots(sampleBots, { platform: "discord" });
    expect(dcBots.map((b) => b.name)).toEqual(["Moderation Bot", "Music Discord"]);

    const allBots = filterBots(sampleBots, { platform: "all" });
    expect(allBots).toHaveLength(4);
  });

  it("filters bots simultaneously by search term and platform", () => {
    // Both 'Moderation Bot' and 'Music Discord' are discord, but only 'Music Discord' has 'music'
    const res1 = filterBots(sampleBots, { search: "music", platform: "discord" });
    expect(res1.map((b) => b.name)).toEqual(["Music Discord"]);

    // Searching 'music' in telegram yields nothing
    const res2 = filterBots(sampleBots, { search: "music", platform: "telegram" });
    expect(res2).toHaveLength(0);

    // Searching 'telegram' in discord yields nothing
    const res3 = filterBots(sampleBots, { search: "telegram", platform: "discord" });
    expect(res3).toHaveLength(0);

    // Searching 'telegram' in telegram yields 'Telegram Shop'
    const res4 = filterBots(sampleBots, { search: "telegram", platform: "telegram" });
    expect(res4.map((b) => b.name)).toEqual(["Telegram Shop"]);
  });

  it("returns empty array when no bots match search query", () => {
    const res = filterBots(sampleBots, { search: "non-existent bot" });
    expect(res).toEqual([]);
  });

  it("handles empty bot lists gracefully", () => {
    expect(filterBots([])).toEqual([]);
    expect(filterBots([], { search: "test", platform: "telegram" })).toEqual([]);
  });
});
