import type { CellMoveAck, RoomSnapshot } from "../types";
import { cloneBoard } from "./board";

type CommittedCell = Pick<CellMoveAck, "revision" | "row" | "col" | "value" | "isComplete" | "remainingLives" | "completedAt">;

/** Applies a committed cell only when it follows the displayed revision. */
export function applyCommittedCell(room: RoomSnapshot, move: CommittedCell): { kind: "applied" | "ignored" | "gap"; room: RoomSnapshot } {
  if (move.revision <= room.revision) return { kind: "ignored", room };
  if (move.revision !== room.revision + 1) return { kind: "gap", room };
  const board = cloneBoard(room.board);
  board[move.row][move.col] = move.value;
  return { kind: "applied", room: { ...room, board, revision: move.revision, isComplete: move.isComplete,
    remainingLives: move.remainingLives ?? room.remainingLives, updatedAt: move.completedAt ?? room.updatedAt } };
}
