import { gameStorageKey } from "@/shared/api/http";

export function saveSoloCredential(id: string, credential: string): void {
  localStorage.setItem(gameStorageKey(`sudoku-solo-player:${id}`), credential);
}
