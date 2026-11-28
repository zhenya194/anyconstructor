/**
 * SQLite persistence for the admin-editable application settings.
 *
 * The whole settings object is stored under one `app_settings` row, so a save
 * is atomic and adding a field later needs no migration. Reads are cached in
 * memory and invalidated on every save.
 */
import { normalizeAppSettings, type AppSettings } from "./app-settings";
import { getAppSetting, saveAppSetting } from "./db.server";
import { setRuntimePromoEmails } from "./runtime-settings";

const KEY = "app";

let cached: AppSettings | null = null;

function load(): AppSettings {
  const raw = getAppSetting(KEY);
  if (!raw) return normalizeAppSettings({});
  try {
    return normalizeAppSettings(JSON.parse(raw));
  } catch {
    return normalizeAppSettings({});
  }
}

/** Current settings, loaded lazily from SQLite and cached. */
export function getAppSettings(): AppSettings {
  if (!cached) {
    cached = load();
    setRuntimePromoEmails(cached.promoProEmails);
  }
  return cached;
}

/**
 * Validates and stores a partial or full settings object. Returns the
 * normalized result that is now in effect.
 */
export function updateAppSettings(input: unknown): AppSettings {
  const next = normalizeAppSettings(input);
  saveAppSetting(KEY, JSON.stringify(next), new Date().toISOString());
  cached = next;
  setRuntimePromoEmails(next.promoProEmails);
  return next;
}

/** Drops the in-memory copy (used by tests and after an external DB change). */
export function resetAppSettingsCache(): void {
  cached = null;
}
