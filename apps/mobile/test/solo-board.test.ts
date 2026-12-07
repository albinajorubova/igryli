import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneBoard, emptyBoard } from "@sudoku/shared";
import { editSoloBoard, resetSoloBoard } from "../src/features/play-solo/model/solo-board";

test("solo editing changes only an empty puzzle cell without mutating the saved board", () => {
  const puzzle = emptyBoard();
  puzzle[0][0] = 5;
  const board = cloneBoard(puzzle);

  assert.equal(editSoloBoard(board, puzzle, { row: 0, col: 0 }, 3), null);
  assert.equal(editSoloBoard(board, puzzle, { row: 9, col: 0 }, 3), null);
  const next = editSoloBoard(board, puzzle, { row: 0, col: 1 }, 3);
  assert.ok(next);
  assert.equal(next[0][1], 3);
  assert.equal(board[0][1], 0);
  assert.equal(editSoloBoard(next, puzzle, { row: 0, col: 1 }, 3), null);
  assert.equal(editSoloBoard(next, puzzle, { row: 0, col: 1 }, 0)?.[0][1], 0);
});

test("solo reset restores clues in a separate board", () => {
  const puzzle = emptyBoard();
  puzzle[4][4] = 7;
  const reset = resetSoloBoard(puzzle);
  assert.deepEqual(reset, puzzle);
  assert.notEqual(reset, puzzle);
  reset[4][4] = 0;
  assert.equal(puzzle[4][4], 7);
});
