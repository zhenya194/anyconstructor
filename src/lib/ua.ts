/** Human-friendly device description of a User-Agent string (pure, client-safe). */
export type UserAgentInfo = {
  browser: string | null;
  os: string | null;
};

const BROWSERS: [string, RegExp][] = [
  ["Edge", /Edg(e|A|iOS)?\//],
  ["Opera", /OPR\/|Opera/],
  ["YaBrowser", /YaBrowser\//],
  ["Samsung Internet", /SamsungBrowser\//],
  ["Firefox", /Firefox\/|FxiOS\//],
  ["Chrome", /Chrome\/|CriOS\//],
  ["Safari", /Safari\//],
];

const SYSTEMS: [string, RegExp][] = [
  ["Android", /Android/],
  ["iOS", /iPhone|iPad|iPod/],
  ["Windows", /Windows NT/],
  ["macOS", /Mac OS X|Macintosh/],
  ["ChromeOS", /CrOS/],
  ["Linux", /Linux/],
];

/** Extracts browser and OS names; nulls when the string is empty or unrecognised. */
export function parseUserAgent(userAgent: string | null | undefined): UserAgentInfo {
  if (!userAgent) return { browser: null, os: null };
  const browser = BROWSERS.find(([, re]) => re.test(userAgent!))?.[0] ?? null;
  const os = SYSTEMS.find(([, re]) => re.test(userAgent!))?.[0] ?? null;
  return { browser, os };
}
