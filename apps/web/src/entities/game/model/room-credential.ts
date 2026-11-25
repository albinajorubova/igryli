const prefix = "sudoku-room-player:";

export function roomCredential(id: string): string | null {
  return localStorage.getItem(`${prefix}${id}`);
}

export function saveRoomCredential(id: string, credential: string): void {
  localStorage.setItem(`${prefix}${id}`, credential);
}

export function roomInviteLink(id: string): string | null {
  const token = localStorage.getItem(`sudoku-room-invite:${id}`);
  return token ? `${window.location.origin}/game/${encodeURIComponent(id)}#invite=${token}` : null;
}

export function saveRoomInvite(id: string, token: string): void {
  localStorage.setItem(`sudoku-room-invite:${id}`, token);
}
