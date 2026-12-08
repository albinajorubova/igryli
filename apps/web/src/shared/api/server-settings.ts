const settingsKey = "sudoku:api-server";

type Settings = { customOrigin: string | null; legacyOrigin: string | null };
type SettingsStorage = Pick<Storage, "getItem" | "setItem">;
export type ApiSettings = Settings & { baseURL: string; origin: string };

export function parseServerAddress(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash) return url.origin;
  } catch { /* Invalid URL. */ }
  return null;
}

export function readApiSettings(defaultURL: string, storage: SettingsStorage | null): ApiSettings {
  const defaultOrigin = new URL(defaultURL).origin;
  let settings: Settings = { customOrigin: null, legacyOrigin: defaultOrigin };
  try {
    const raw = storage?.getItem(settingsKey);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings> | null;
      settings = {
        customOrigin: typeof saved?.customOrigin === "string" ? parseServerAddress(saved.customOrigin) : null,
        legacyOrigin: typeof saved?.legacyOrigin === "string" ? saved.legacyOrigin : null,
      };
    } else {
      storage?.setItem(settingsKey, JSON.stringify(settings));
    }
  } catch {
    settings.legacyOrigin = null;
  }
  return { ...settings, baseURL: settings.customOrigin ?? defaultURL, origin: settings.customOrigin ?? defaultOrigin };
}

export function writeServerAddress(storage: SettingsStorage, settings: ApiSettings, address: string | null): void {
  const customOrigin = address === null ? null : parseServerAddress(address);
  if (address !== null && customOrigin === null) throw new Error("Invalid server address");
  storage.setItem(settingsKey, JSON.stringify({ customOrigin, legacyOrigin: settings.legacyOrigin }));
}

export function apiStorageKey(settings: ApiSettings, key: string): string {
  return settings.origin === settings.legacyOrigin ? key : `sudoku-server:${encodeURIComponent(settings.origin)}:${key}`;
}
