import { EMPTY, SIZE, type Board, type CheckGameResult, type Position } from "../types";
import { hasConflicts } from "./conflicts";
import { isFilled, isSolvedBoard } from "./validate";

/** Evaluates a player board against the trusted puzzle and solution without changing either. */
export function evaluateBoard(puzzle: Board, board: Board, solution: Board): CheckGameResult {
  const isComplete = isFilled(board);
  const correctCells: Position[] = [];
  const incorrectCells: Position[] = [];
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (puzzle[row][col] !== EMPTY || board[row][col] === EMPTY) continue;
      (board[row][col] === solution[row][col] ? correctCells : incorrectCells).push({ row, col });
    }
  }
  return {
    isComplete,
    isCorrect: isSolvedBoard(board, solution),
    hasConflicts: hasConflicts(board),
    correctCells,
    incorrectCells,
  };
}
