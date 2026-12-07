import { gameSettingsSchema, playerSeatSchema, type GameDto, type RoomSnapshot, type PlayerSeat, type SoloSnapshot } from "@sudoku/shared";
import type { GameRecord } from "./game.record";

export function toGameDto(game: GameRecord): GameDto {
  return {
    id: game.id,
    puzzle: game.puzzle,
    board: game.board,
    difficulty: game.difficulty,
    revision: game.revision,
    isComplete: game.isComplete,
    createdAt: game.createdAt.toISOString(),
    updatedAt: game.updatedAt.toISOString(),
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
    ...toGameDto(game),
    updatedAt: (completedAt ?? game.updatedAt).toISOString(),
    mode: "duo",
    settings: game.settings ?? gameSettingsSchema.parse({ difficulty: game.difficulty }),
    remainingLives: game.remainingLives,
    selfSeat,
    players: players.map((player) => ({ seat: playerSeatSchema.parse(player.seat), joinedAt: player.joinedAt.toISOString() })),
  };
}
