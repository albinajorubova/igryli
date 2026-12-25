import { ROOM_MOVE_LIMIT, type CellMoveAck, type RoomSnapshot } from "../types";
import { cloneBoard } from "./board";

type CommittedCell = Pick<CellMoveAck, "revision" | "actorSeat" | "row" | "col" | "value" | "isComplete" | "remainingLives" | "completedAt">;

/** Applies a committed cell only when it follows the displayed revision. */
export function applyCommittedCell(room: RoomSnapshot, move: CommittedCell): { kind: "applied" | "ignored" | "gap"; room: RoomSnapshot } {
  if (move.revision <= room.revision) return { kind: "ignored", room };
  if (move.revision !== room.revision + 1) return { kind: "gap", room };
  const board = cloneBoard(room.board);
  const { revision, actorSeat, row, col, value } = move;
  board[row][col] = value;
  const moves = [{ gameId: room.id, revision, actorSeat, row, col, value }, ...(room.moves ?? [])].slice(0, ROOM_MOVE_LIMIT);
  return { kind: "applied", room: { ...room, board, revision, moves, isComplete: move.isComplete,
    remainingLives: move.remainingLives ?? room.remainingLives, updatedAt: move.completedAt ?? room.updatedAt } };
}
