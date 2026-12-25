import assert from "node:assert/strict";
import test from "node:test";
import { applyCommittedCell, cloneBoard, type RoomSnapshot } from "../src/index";
import { PUZZLE } from "./fixtures";

const room: RoomSnapshot = {
  id: "room", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), difficulty: "easy",
  isComplete: false, createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z",
  mode: "duo", revision: 0, selfSeat: 1, players: [{ seat: 1, joinedAt: "2026-11-19T00:00:00.000Z" }],
  settings: { difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false }, remainingLives: 3,
};

test("room revisions apply committed digits and clears in order without mutating a prior snapshot", () => {
  const digit = applyCommittedCell(room, { actorSeat: 1, revision: 1, row: 0, col: 0, value: 5, isComplete: false, remainingLives: 2 });
  assert.equal(digit.kind, "applied");
  assert.equal(digit.room.board[0][0], 5);
  assert.equal(digit.room.remainingLives, 2);
  assert.equal(room.board[0][0], 0);
  const clear = applyCommittedCell(digit.room, { actorSeat: 2, revision: 2, row: 0, col: 0, value: 0, isComplete: false });
  assert.equal(clear.kind, "applied");
  assert.equal(clear.room.board[0][0], 0);
  assert.equal(clear.room.revision, 2);
  assert.equal(clear.room.remainingLives, 2);
  assert.deepEqual(clear.room.moves, [
    { gameId: room.id, actorSeat: 2, revision: 2, row: 0, col: 0, value: 0 },
    { gameId: room.id, actorSeat: 1, revision: 1, row: 0, col: 0, value: 5 },
  ]);
});

test("duplicate events are ignored and a revision gap requests resynchronization", () => {
  const newer = applyCommittedCell(room, { actorSeat: 1, revision: 2, row: 0, col: 0, value: 5, isComplete: false });
  assert.equal(newer.kind, "gap");
  assert.equal(newer.room, room);
  const completedAt = "2026-11-19T00:05:00.000Z";
  const applied = applyCommittedCell(room, { actorSeat: 1, revision: 1, row: 0, col: 0, value: 5, isComplete: true, completedAt });
  assert.equal(applied.room.isComplete, true);
  const duplicate = applyCommittedCell(applied.room, { actorSeat: 1, revision: 1, row: 0, col: 0, value: 2, isComplete: false });
  assert.equal(duplicate.kind, "ignored");
  assert.equal(duplicate.room.board[0][0], 5);
  assert.equal(duplicate.room.isComplete, true);
  assert.equal(duplicate.room.updatedAt, completedAt);
  assert.equal(duplicate.room.moves?.length, 1);
});
