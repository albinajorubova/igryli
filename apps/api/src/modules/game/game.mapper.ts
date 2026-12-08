import { gameSettingsSchema, playerSeatSchema, type GameDto, type RoomSnapshot, type PlayerSeat, type SoloSnapshot } from "@sudoku/shared";
import type { GameRecord } from "./game.record";

export function toGameDto(game: GameRecord, completedAt = game.completedAt ?? game.updatedAt): GameDto {
  return {
    id: game.id,
    puzzle: game.puzzle,
    board: game.board,
    difficulty: game.difficulty,
    revision: game.revision,
    isComplete: game.isComplete,
    createdAt: game.createdAt.toISOString(),
    updatedAt: (game.isComplete ? completedAt : game.updatedAt).toISOString(),
  };
}

export function toSoloSnapshot(game: GameRecord): SoloSnapshot {
  return { ...toGameDto(game), mode: "solo",
    ...(game.settings ? { settings: game.settings } : {}) };
}

export function toRoomSnapshot(
  game: GameRecord,
  players: { seat: number; joinedAt: Date }[],
  selfSeat: PlayerSeat,
  completedAt?: Date,
): RoomSnapshot {
  return {
    ...toGameDto(game, completedAt),
    mode: "duo",
    ...(game.roomId ? { roomId: game.roomId } : {}),
    settings: game.settings ?? gameSettingsSchema.parse({ difficulty: game.difficulty }),
    remainingLives: game.remainingLives,
    selfSeat,
    players: players.map((player) => ({ seat: playerSeatSchema.parse(player.seat), joinedAt: player.joinedAt.toISOString() })),
  };
}
