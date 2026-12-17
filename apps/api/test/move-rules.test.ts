import assert from "node:assert/strict";
import test from "node:test";
import { cloneBoard, type CellMoveCommand } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import type { GameRecord } from "../src/modules/game/game.record";
import { prepareMove } from "../src/modules/game/move-rules";

const createdAt = new Date("2026-11-25T12:00:00.000Z");
const mutationId = "4fb8bf78-cdc1-40c6-a887-9686eb3203bb";

function room(): GameRecord {
  return {
    id: "room", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), solution: cloneBoard(SOLUTION),
    difficulty: "easy", settings: { difficulty: "easy", playMode: "lives", feedbackMode: "always", hints: false },
    remainingLives: 3, mode: "duo", revision: 0,
    isComplete: false, createdAt, updatedAt: createdAt,
  };
}

test("room move rules preserve the stored board and count an incorrect life", () => {
  const game = room();
  const command: CellMoveCommand = { row: 0, col: 0, value: 1, expectedValue: 0, mutationId };
  const result = prepareMove(game, command, createdAt.getTime());
  assert.equal(result.kind, "accepted");
  if (result.kind !== "accepted") return;
  assert.equal(game.board[0][0], 0);
  assert.equal(result.board[0][0], 1);
  assert.equal(result.remainingLives, 2);
  const repeat = { ...command, expectedValue: command.value };
  assert.equal(prepareMove({ ...game, board: result.board }, repeat, createdAt.getTime()).kind, "unchanged");
  assert.equal(prepareMove(game, { ...command, value: 0 }, createdAt.getTime()).kind, "unchanged");
  assert.equal(result.isComplete, false);
});

test("room move rules reject givens, stale cells, and expired timers", () => {
  const game = room();
  const command: CellMoveCommand = { row: 0, col: 0, value: 5, expectedValue: 0, mutationId };
  assert.equal(prepareMove(game, { ...command, col: 2 }, createdAt.getTime()).kind, "given");
  assert.equal(prepareMove(game, { ...command, expectedValue: 3 }, createdAt.getTime()).kind, "stale");
  game.settings = { difficulty: "easy", playMode: "timed", feedbackMode: "off", hints: false };
  assert.equal(prepareMove(game, command, createdAt.getTime() + 86_400_000).kind, "expired");
});
