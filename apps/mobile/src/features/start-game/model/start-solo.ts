import { gameSettingsSchema, MAX_LIVES, type GameSettings } from "@sudoku/shared";
import { gameClient } from "../../../entities/game/api";
import { saveLastGameId, saveSoloLocalState } from "../../../shared/storage/game-storage";

/** Starts a solo game with the same settings contract as the browser. */
export async function startSolo(input: GameSettings): Promise<{ id: string; savedForResume: boolean }> {
  const settings = gameSettingsSchema.parse(input);
  const snapshot = await gameClient.createSolo(settings);
  try {
    await saveSoloLocalState(snapshot.id, { settings, startedAt: Date.now(), remainingLives: MAX_LIVES });
    await saveLastGameId(snapshot.id);
    return { id: snapshot.id, savedForResume: true };
  } catch {
    return { id: snapshot.id, savedForResume: false };
  }
}
