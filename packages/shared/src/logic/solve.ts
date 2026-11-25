import { type Board, type Digit } from "../types";
import { cloneBoard, findEmpty, shuffledDigits } from "./board";
import { hasConflicts } from "./conflicts";
import { canPlace } from "./validate";

export function solveBoard(board: Board, randomize = false): Board | null {
  const next = cloneBoard(board);
  return fill(next, randomize) ? next : null;
}

export function fill(board: Board, randomize = false): boolean {
  if (hasConflicts(board)) return false;
  return fillValidBoard(board, randomize);
}

function fillValidBoard(board: Board, randomize: boolean): boolean {
  const empty = findEmpty(board);
  if (!empty) {
    return true;
  }

  const digits = randomize ? shuffledDigits() : ([1, 2, 3, 4, 5, 6, 7, 8, 9] as Digit[]);

  for (const digit of digits) {
    if (!canPlace(board, empty.row, empty.col, digit)) {
      continue;
    }
    board[empty.row][empty.col] = digit;
    if (fillValidBoard(board, randomize)) {
      return true;
    }
    board[empty.row][empty.col] = 0;
  }

  return false;
}

export function countSolutions(board: Board, limit = 2): number {
  if (hasConflicts(board)) return 0;
  let count = 0;

  const search = (): boolean => {
    if (count >= limit) {
      return true;
    }

    const empty = findEmpty(board);
    if (!empty) {
      count += 1;
      return count >= limit;
    }

    for (const digit of [1, 2, 3, 4, 5, 6, 7, 8, 9] as Digit[]) {
      if (!canPlace(board, empty.row, empty.col, digit)) {
        continue;
      }
      board[empty.row][empty.col] = digit;
      const stop = search();
      board[empty.row][empty.col] = 0;
      if (stop) {
        return true;
      }
    }

    return false;
  };

  search();
  return count;
}
