import { gameSettingsSchema, MAX_LIVES, type GameSettings } from "@sudoku/shared";
import type { GameServices } from "../../../entities/game/api";

/** Starts a solo game with the same settings contract as the browser. */
export async function startSolo(input: GameSettings, { gameClient, storage }: GameServices, accountToken?: string): Promise<{ id: string; savedForResume: boolean }> {
  const settings = gameSettingsSchema.parse(input);
  const { snapshot, playerCredential } = await gameClient.createSolo(settings, accountToken);
  await storage.saveSoloCredential(snapshot.id, playerCredential).catch(() => undefined);
  try {
    await storage.saveSoloLocalState(snapshot.id, { settings, startedAt: Date.now(), remainingLives: MAX_LIVES });
    await storage.saveLastGameId(snapshot.id);
    return { id: snapshot.id, savedForResume: true };
  } catch {
    return { id: snapshot.id, savedForResume: false };
  }
}
