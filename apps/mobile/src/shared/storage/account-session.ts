import { accountSessionTokenSchema } from "@sudoku/shared";
import * as SecureStore from "expo-secure-store";
import { gameStorageKey } from "../config/server-address";

const tokens = new Map<string, string | null>();
const sessionKey = (origin: string) => gameStorageKey("sudoku-account-session", origin, null);

export async function readAccountToken(origin: string): Promise<string | undefined> {
  const cached = tokens.get(origin);
  if (cached !== undefined) return cached ?? undefined;
  const stored = await SecureStore.getItemAsync(sessionKey(origin));
  return accountSessionTokenSchema.safeParse(stored).data;
}

export async function writeAccountToken(origin: string, token: string | null): Promise<void> {
  tokens.set(origin, token);
  if (token) await SecureStore.setItemAsync(sessionKey(origin), token);
  else await SecureStore.deleteItemAsync(sessionKey(origin));
}
