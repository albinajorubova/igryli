import { accountSessionTokenSchema } from "@sudoku/shared";
import { currentApiOrigin } from "./http";

type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const sessionKey = `sudoku:account:${currentApiOrigin}`;
let memoryToken: string | null | undefined;

export function readAccountToken(storage?: SessionStorage): string | undefined {
  if (!storage && memoryToken !== undefined) return memoryToken ?? undefined;
  try {
    return accountSessionTokenSchema.safeParse((storage ?? window.sessionStorage).getItem(sessionKey)).data;
  } catch {
    return undefined;
  }
}

export function writeAccountToken(token: string, storage?: SessionStorage): void {
  if (!storage) memoryToken = token || null;
  try {
    const target = storage ?? window.sessionStorage;
    if (token) target.setItem(sessionKey, token);
    else target.removeItem(sessionKey);
  } catch { /* The current tab can still use an in-memory session. */ }
}
