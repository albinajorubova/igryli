import { gameStorageKey } from "@/shared/api/http";
import { readAccountToken } from "@/shared/api/account-session";

const prefix = "sudoku-room-player:";

export function roomCredential(id: string): string | null {
  return localStorage.getItem(gameStorageKey(`${prefix}${id}`));
}

export function roomAccessToken(id: string): string | undefined {
  return roomCredential(id) ?? readAccountToken();
}

export function saveRoomCredential(id: string, credential: string): void {
  localStorage.setItem(gameStorageKey(`${prefix}${id}`), credential);
}

export function roomInviteLink(id: string): string | null {
  const token = localStorage.getItem(gameStorageKey(`sudoku-room-invite:${id}`));
  return token ? `${window.location.origin}/game/${encodeURIComponent(id)}#invite=${token}` : null;
}

export function saveRoomInvite(id: string, token: string): void {
  localStorage.setItem(gameStorageKey(`sudoku-room-invite:${id}`), token);
}
