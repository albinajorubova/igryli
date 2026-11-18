import type { GameDto } from "@sudoku/shared";
import type { GameRecord } from "./game.record";

export function toGameDto(game: GameRecord): GameDto {
  return {
    id: game.id,
    puzzle: game.puzzle,
    board: game.board,
    difficulty: game.difficulty,
    isComplete: game.isComplete,
    createdAt: game.createdAt.toISOString(),
    updatedAt: game.updatedAt.toISOString(),
  };
}
