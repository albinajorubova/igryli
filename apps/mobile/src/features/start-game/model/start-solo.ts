import { gameSettingsSchema, MAX_LIVES, type GameSettings, type SoloCreateResponse } from "@sudoku/shared";
import type { GameServices } from "../../../entities/game/api";

/** Starts a solo game with the same settings contract as the browser. */
export async function startSolo(input: GameSettings, { gameClient, storage }: GameServices, accountToken?: string): Promise<{ id: string; savedForResume: boolean }> {
  const created = await gameClient.createSolo(gameSettingsSchema.parse(input), accountToken);
  return saveStartedSolo(created, storage);
}

export async function saveStartedSolo({ snapshot, playerCredential }: SoloCreateResponse, storage: GameServices["storage"]) {
  const settings = snapshot.settings ?? gameSettingsSchema.parse({ difficulty: snapshot.difficulty });
  await storage.saveSoloCredential(snapshot.id, playerCredential).catch(() => undefined);
  try {
    await storage.saveSoloLocalState(snapshot.id, { settings, startedAt: Date.parse(snapshot.createdAt), remainingLives: MAX_LIVES });
    await storage.saveLastGameId(snapshot.id);
    return { id: snapshot.id, savedForResume: true };
  } catch {
    return { id: snapshot.id, savedForResume: false };
  }
}
