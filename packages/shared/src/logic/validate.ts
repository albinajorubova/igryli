import { BOX, EMPTY, SIZE, type Board, type Digit, type Position } from "../types";
import { boxOrigin } from "./board";

/** Returns the first clue changed in a player board, or null when all clues match. */
export function findChangedGiven(puzzle: Board, board: Board): Position | null {
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (puzzle[row][col] !== EMPTY && puzzle[row][col] !== board[row][col]) return { row, col };
    }
  }
  return null;
}

export function canPlace(board: Board, row: number, col: number, digit: Digit): boolean {
  for (let i = 0; i < SIZE; i += 1) {
    if (board[row][i] === digit || board[i][col] === digit) {
      return false;
    }
  }

  const startRow = boxOrigin(row);
  const startCol = boxOrigin(col);

  for (let r = 0; r < BOX; r += 1) {
    for (let c = 0; c < BOX; c += 1) {
      if (board[startRow + r][startCol + c] === digit) {
        return false;
      }
    }
  }

  return true;
}

export function isFilled(board: Board): boolean {
  return board.every((row) => row.every((cell) => cell !== EMPTY));
}

export function boardsEqual(a: Board, b: Board): boolean {
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (a[row][col] !== b[row][col]) {
        return false;
      }
    }
  }
  return true;
}

/** Returns whether a filled player board matches the trusted solution. */
export function isSolvedBoard(board: Board, solution: Board): boolean {
  return isFilled(board) && boardsEqual(board, solution);
}

export function relatedTo(selected: Position, target: Position): boolean {
  if (selected.row === target.row && selected.col === target.col) {
    return false;
  }

  return (
    selected.row === target.row ||
    selected.col === target.col ||
    (boxOrigin(selected.row) === boxOrigin(target.row) &&
      boxOrigin(selected.col) === boxOrigin(target.col))
  );
}
