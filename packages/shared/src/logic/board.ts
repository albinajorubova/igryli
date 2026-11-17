import {
  BOX,
  DIGITS,
  EMPTY,
  SIZE,
  type Board,
  type CellValue,
  type Digit,
  type Position,
} from "../types";

export function emptyBoard(): Board {
  return Array.from({ length: SIZE }, () =>
    Array.from({ length: SIZE }, () => EMPTY),
  );
}

export function cloneBoard(board: Board): Board {
  return board.map((row) => [...row]);
}

export function inBounds(row: number, col: number): boolean {
  return row >= 0 && row < SIZE && col >= 0 && col < SIZE;
}

export function boxOrigin(index: number): number {
  return Math.floor(index / BOX) * BOX;
}

export function sameBox(a: Position, b: Position): boolean {
  return boxOrigin(a.row) === boxOrigin(b.row) && boxOrigin(a.col) === boxOrigin(b.col);
}

export function isGivenCell(puzzle: Board, row: number, col: number): boolean {
  return puzzle[row][col] !== EMPTY;
}

export function isDigit(value: CellValue): value is Digit {
  return value !== EMPTY;
}

export function eachCell(fn: (pos: Position) => void): void {
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      fn({ row, col });
    }
  }
}

export function shuffle<T>(items: readonly T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function shuffledDigits(): Digit[] {
  return shuffle(DIGITS);
}

export function findEmpty(board: Board): Position | null {
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (board[row][col] === EMPTY) {
        return { row, col };
      }
    }
  }
  return null;
}
