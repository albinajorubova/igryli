import type { Board, GameDto } from "@sudoku/shared";
import type { Game } from "@prisma/client";

export function toGameDto(game: Game): GameDto {
  return {
    id: game.id,
    puzzle: game.puzzle as Board,
    board: game.board as Board,
    difficulty: game.difficulty as GameDto["difficulty"],
    isComplete: game.isComplete,
    createdAt: game.createdAt.toISOString(),
    updatedAt: game.updatedAt.toISOString(),
  };
}
