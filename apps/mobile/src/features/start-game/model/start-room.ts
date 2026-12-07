import { gameSettingsSchema, type GameSettings } from "@sudoku/shared";
import { gameClient } from "../../../entities/game/api";
import { saveLastGameId, saveRoomCredential, saveRoomInvite } from "../../../shared/storage/game-storage";

export async function startRoom(input: GameSettings): Promise<{ id: string; savedForResume: boolean }> {
  const created = await gameClient.createRoom(gameSettingsSchema.parse(input));
  const id = created.snapshot.id;
  await saveRoomCredential(id, created.playerCredential);
  await saveRoomInvite(id, created.inviteToken);
  try {
    await saveLastGameId(id);
    return { id, savedForResume: true };
  } catch {
    return { id, savedForResume: false };
  }
}
