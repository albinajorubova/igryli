import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator } from "react-native";
import { mobileApiUrl } from "./runtime";
import { parseServerAddress } from "./server-address";
import { colors } from "../ui/theme";

const storageKey = "sudoku:api-server";
export const defaultApiOrigin = new URL(mobileApiUrl).origin;
type Preferences = { customOrigin: string | null; legacyOrigin: string | null };
type ApiServer = { origin: string; legacyOrigin: string | null; saveOrigin: (origin: string | null) => Promise<void> };
const ApiServerContext = createContext<ApiServer | null>(null);

export function ApiServerProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        const stored: unknown = raw === null ? null : JSON.parse(raw);
        const record = stored && typeof stored === "object" ? stored as Partial<Preferences> : {};
        const next: Preferences = {
          customOrigin: typeof record.customOrigin === "string" ? parseServerAddress(record.customOrigin) : null,
          legacyOrigin: raw === null ? defaultApiOrigin : typeof record.legacyOrigin === "string" ? record.legacyOrigin : null,
        };
        if (raw === null) await AsyncStorage.setItem(storageKey, JSON.stringify(next));
        if (active) setPreferences(next);
      } catch {
        if (active) setPreferences({ customOrigin: null, legacyOrigin: null });
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  if (!preferences) return <ActivityIndicator color={colors.accent} accessibilityLabel="Загрузка настроек" style={{ flex: 1 }} />;
  const current = preferences;
  async function saveOrigin(origin: string | null) {
    const customOrigin = origin === null ? null : parseServerAddress(origin);
    if (origin !== null && customOrigin === null) throw new Error("Invalid server address");
    const next = { ...current, customOrigin };
    await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    setPreferences(next);
  }
  return (
    <ApiServerContext.Provider value={{ origin: current.customOrigin ?? defaultApiOrigin, legacyOrigin: current.legacyOrigin, saveOrigin }}>
      {children}
    </ApiServerContext.Provider>
  );
}

export function useApiServer(): ApiServer {
  const server = useContext(ApiServerContext);
  if (!server) throw new Error("API server settings are unavailable");
  return server;
}
