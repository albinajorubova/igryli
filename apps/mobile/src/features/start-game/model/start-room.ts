import { gameSettingsSchema, type DuoCreateResponse, type GameSettings } from "@sudoku/shared";
import type { GameServices } from "../../../entities/game/api";

export async function startRoom(input: GameSettings, { gameClient, storage }: GameServices, accountToken?: string): Promise<{ id: string; savedForResume: boolean }> {
  const created = await gameClient.createRoom(gameSettingsSchema.parse(input), accountToken);
  return saveStartedRoom(created, storage);
}

export async function saveStartedRoom(created: DuoCreateResponse, storage: GameServices["storage"]) {
  const id = created.snapshot.roomId ?? created.snapshot.id;
  await storage.saveRoomCredential(id, created.playerCredential);
  await storage.saveRoomInvite(id, created.inviteToken);
  try {
    await storage.saveLastGameId(id);
    return { id, savedForResume: true };
  } catch {
    return { id, savedForResume: false };
  }
}
