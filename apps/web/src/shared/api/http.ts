import axios from "axios";
import { apiStorageKey, readApiSettings, writeServerAddress } from "./server-settings";

export const defaultApiURL = new URL(import.meta.env?.VITE_API_URL ?? "http://localhost:3001",
  typeof window === "undefined" ? "http://localhost:3001" : window.location.href).href;

function loadApiSettings() {
  try {
    return readApiSettings(defaultApiURL, typeof window === "undefined" ? null : window.localStorage);
  } catch {
    return { ...readApiSettings(defaultApiURL, null), legacyOrigin: null };
  }
}

const apiSettings = loadApiSettings();

export const http = axios.create({
  baseURL: apiSettings.baseURL,
  timeout: 10_000,
  headers: { "Content-Type": "application/json" },
});

export const currentApiOrigin = apiSettings.origin;
export const hasCustomApiOrigin = apiSettings.customOrigin !== null;

export function gameStorageKey(key: string): string {
  return apiStorageKey(apiSettings, key);
}

export async function checkApiHealth(baseURL: string): Promise<void> {
  const { data } = await http.get<unknown>(new URL("/health", baseURL).href);
  if (!data || typeof data !== "object" || !("ok" in data) || data.ok !== true) throw new Error("Invalid health response");
}

export function saveServerAddress(address: string | null): void {
  writeServerAddress(localStorage, apiSettings, address);
}
