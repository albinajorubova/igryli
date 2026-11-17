import { EMPTY, SIZE, type Board, type Position } from "../types";

export type ConflictMap = boolean[][];

export function emptyConflicts(): ConflictMap {
  return Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => false));
}

function markGroup(board: Board, cells: Position[], conflicts: ConflictMap): void {
  const seen = new Map<number, Position[]>();

  for (const cell of cells) {
    const value = board[cell.row][cell.col];
    if (value === EMPTY) {
      continue;
    }
    const list = seen.get(value) ?? [];
    list.push(cell);
    seen.set(value, list);
  }

  for (const list of seen.values()) {
    if (list.length < 2) {
      continue;
    }
    for (const cell of list) {
      conflicts[cell.row][cell.col] = true;
    }
  }
}

export function findConflicts(board: Board): ConflictMap {
  const conflicts = emptyConflicts();

  for (let row = 0; row < SIZE; row += 1) {
    markGroup(
      board,
      Array.from({ length: SIZE }, (_, col) => ({ row, col })),
      conflicts,
    );
  }

  for (let col = 0; col < SIZE; col += 1) {
    markGroup(
      board,
      Array.from({ length: SIZE }, (_, row) => ({ row, col })),
      conflicts,
    );
  }

  for (let boxRow = 0; boxRow < SIZE; boxRow += 3) {
    for (let boxCol = 0; boxCol < SIZE; boxCol += 3) {
      const cells: Position[] = [];
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          cells.push({ row: boxRow + r, col: boxCol + c });
        }
      }
      markGroup(board, cells, conflicts);
    }
  }

  return conflicts;
}

export function hasConflicts(board: Board): boolean {
  const conflicts = findConflicts(board);
  return conflicts.some((row) => row.some(Boolean));
}
