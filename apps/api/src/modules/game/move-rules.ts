import { cloneBoard, EMPTY, isSolvedBoard, timeLimitSeconds, type CellMoveCommand } from "@sudoku/shared";
import type { GameRecord } from "./game.record";

/** Decides a room move against state locked by the repository transaction. */
export function prepareMove(game: GameRecord, command: CellMoveCommand, now: number) {
  if (game.isComplete) return { kind: "complete" as const };
  if (game.settings?.playMode === "timed" && now - game.createdAt.getTime() >= timeLimitSeconds(game.difficulty) * 1000) {
    return { kind: "expired" as const };
  }
  if (game.settings?.playMode === "lives" && game.remainingLives === 0) return { kind: "no_lives" as const };
  if (game.puzzle[command.row][command.col] !== EMPTY) return { kind: "given" as const };
  if (game.board[command.row][command.col] !== command.expectedValue) return { kind: "stale" as const };
  if (command.value === command.expectedValue) return { kind: "unchanged" as const };

  const board = cloneBoard(game.board);
  board[command.row][command.col] = command.value;
  const remainingLives = game.settings?.playMode === "lives" && command.value !== EMPTY && command.value !== game.solution[command.row][command.col]
    ? Math.max(0, game.remainingLives - 1)
    : game.remainingLives;
  return { kind: "accepted" as const, board, isComplete: isSolvedBoard(board, game.solution), remainingLives };
}
