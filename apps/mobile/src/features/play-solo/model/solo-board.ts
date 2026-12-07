import { cloneBoard, inBounds, isGivenCell, type Board, type CellValue, type CheckGameResult, type Position, type SoloSnapshot } from "@sudoku/shared";
import type { createGameClient } from "../../../entities/game/api/game-client";

/** Returns a new board for an editable cell, or null when the move changes nothing. */
export function editSoloBoard(board: Board, puzzle: Board, position: Position, value: CellValue): Board | null {
  if (!inBounds(position.row, position.col) || isGivenCell(puzzle, position.row, position.col)) return null;
  if (board[position.row][position.col] === value) return null;
  const next = cloneBoard(board);
  next[position.row][position.col] = value;
  return next;
}

export function resetSoloBoard(puzzle: Board): Board {
  return cloneBoard(puzzle);
}

export async function saveSoloBoard(
  client: Pick<ReturnType<typeof createGameClient>, "checkSolo" | "saveSolo">,
  current: SoloSnapshot,
  board: Board,
  checkMove: boolean,
  isCurrent: () => boolean,
) {
  let feedback: CheckGameResult | null = null;
  if (checkMove) {
    try {
      feedback = await client.checkSolo(current.id, board);
    } catch {
      return { kind: "check_failed" } as const;
    }
    if (!isCurrent()) return { kind: "cancelled" } as const;
  }
  try {
    const snapshot = await client.saveSolo(current.id, board, current.revision);
    return { kind: "saved", snapshot, feedback } as const;
  } catch (error) {
    return { kind: "save_failed", error } as const;
  }
}
