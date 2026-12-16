import type { GameServices } from "../../../entities/game/api";

export async function startRoom({ gameClient, storage }: GameServices, accountToken?: string): Promise<{ id: string; savedForResume: boolean }> {
  const created = await gameClient.createLobby(accountToken);
  const id = created.lobby.id;
  await storage.saveRoomCredential(id, created.playerCredential);
  await storage.saveRoomInvite(id, created.inviteToken);
  try {
    await storage.saveLastGameId(id);
    return { id, savedForResume: true };
  } catch {
    return { id, savedForResume: false };
  }
}
