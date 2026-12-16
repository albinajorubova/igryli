import type { Room } from "@prisma/client";
import { gameSettingsSchema, generatePuzzle, playerSeatSchema, type PlayerSeat, type RoomLobby, type RoomLobbyAction } from "@sudoku/shared";
import { gameError, notFound } from "../../lib/http-error";
import { prisma } from "../../lib/prisma";
import { gameRepository } from "./game.repository";
import { newToken, requirePlayerSeat, tokenHash } from "./room-access";
import { HttpStatus } from "../../lib/http-status";

export async function toLobby(room: Room, selfSeat: PlayerSeat): Promise<RoomLobby> {
  const players = await gameRepository.findPlayers(room.id);
  return {
    mode: "lobby", id: room.id, gameId: room.currentGameId, selfSeat,
    settings: gameSettingsSchema.parse(room.lobbySettings ?? { difficulty: "easy" }),
    settingsRevision: room.settingsRevision,
    readySeats: [...(room.hostReady ? [1 as const] : []), ...(room.guestReady ? [2 as const] : [])],
    players: players.map((player) => ({ seat: playerSeatSchema.parse(player.seat), joinedAt: player.joinedAt.toISOString() })),
  };
}

export const lobbyService = {
  async create(accountId?: string) {
    const playerCredential = newToken();
    const inviteToken = newToken();
    const room = await prisma.room.create({ data: {
      inviteTokenHash: tokenHash(inviteToken),
      players: { create: { seat: 1, credentialHash: tokenHash(playerCredential), accountId } },
    } });
    return { lobby: await toLobby(room, 1), playerCredential, inviteToken };
  },

  async get(id: string, credential?: string) {
    const room = await gameRepository.findRoom(id);
    if (!room) throw notFound("Game");
    return toLobby(room, await requirePlayerSeat(id, credential));
  },

  async act(id: string, action: RoomLobbyAction, credential?: string) {
    const seat = await requirePlayerSeat(id, credential);
    if (action.type !== "ready" && seat !== 1) throw gameError(HttpStatus.FORBIDDEN, "room_host_required", "Only the host can do this");
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${id} FOR UPDATE`;
      const room = await tx.room.findUnique({ where: { id } });
      if (!room) throw notFound("Game");
      if (room.currentGameId) {
        if (action.type === "start") return room;
        throw gameError(HttpStatus.CONFLICT, "room_already_started", "The game has already started");
      }
      if (action.revision !== room.settingsRevision) throw gameError(HttpStatus.CONFLICT, "stale_room_settings", "Room settings changed");
      if (action.type === "settings") {
        const previous = gameSettingsSchema.parse(room.lobbySettings ?? { difficulty: "easy" });
        if (JSON.stringify(previous) === JSON.stringify(action.settings)) return room;
        return tx.room.update({ where: { id }, data: {
          lobbySettings: action.settings, settingsRevision: { increment: 1 }, hostReady: false, guestReady: false,
        } });
      }
      if (action.type === "ready") {
        return tx.room.update({ where: { id }, data: seat === 1 ? { hostReady: action.ready } : { guestReady: action.ready } });
      }
      if (!room.hostReady || !room.guestReady) throw gameError(HttpStatus.CONFLICT, "room_not_ready", "Both seats must be ready");
      const settings = gameSettingsSchema.parse(room.lobbySettings ?? { difficulty: "easy" });
      const { puzzle, solution, difficulty } = generatePuzzle(settings.difficulty);
      const game = await tx.game.create({ data: {
        puzzle, solution, difficulty, settings, board: puzzle, roomId: id, mode: "duo", createdAt: new Date(),
      } });
      return tx.room.update({ where: { id }, data: { currentGameId: game.id } });
    });
    return toLobby(updated, seat);
  },
};
