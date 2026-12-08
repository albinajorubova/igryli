import { privateTokenSchema } from "@sudoku/shared";

export function parseRoomInvite(input: string): { id: string; token: string } | null {
  try {
    const url = new URL(input.trim());
    if (!["http:", "https:", "sudoku:"].includes(url.protocol)) return null;
    const id = /^\/game\/([A-Za-z0-9_-]+)$/.exec(url.pathname)?.[1];
    const token = privateTokenSchema.safeParse(new URLSearchParams(url.hash.slice(1)).get("invite"));
    return id && token.success ? { id, token: token.data } : null;
  } catch {
    return null;
  }
}
