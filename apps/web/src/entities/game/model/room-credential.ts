const prefix = "sudoku-room-player:";

export function roomCredential(id: string): string | null {
  return localStorage.getItem(`${prefix}${id}`);
}

export function saveRoomCredential(id: string, credential: string): void {
  localStorage.setItem(`${prefix}${id}`, credential);
}
