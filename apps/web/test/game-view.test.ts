import assert from "node:assert/strict";
import test from "node:test";
import { cloneBoard, findConflicts, type GameDto } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { cellView } from "../src/entities/game/model/cell-view";
import { checkResultTone } from "../src/entities/game/model/check-result-message";
import { difficultyLabel, gameModeLabel, gameTimeLabel } from "../src/entities/game/lib/presentation";
import { gameKeyAction } from "../src/features/game-input/model/use-game-keyboard";

test("keyboard actions map digits, clearing, and arrows without changing the board", () => {
  assert.deepEqual(gameKeyAction("5"), { type: "value", value: 5 });
  assert.deepEqual(gameKeyAction("Backspace"), { type: "value", value: 0 });
  assert.deepEqual(gameKeyAction("Delete"), { type: "value", value: 0 });
  assert.deepEqual(gameKeyAction("0"), { type: "value", value: 0 });
  assert.deepEqual(gameKeyAction("ArrowLeft"), { type: "move", row: 0, col: -1 });
  assert.equal(gameKeyAction("a"), null);
  assert.equal(gameKeyAction("10"), null);
});

test("cell view derives selection, clues, conflict feedback, and box borders", () => {
  const board = cloneBoard(PUZZLE);
  board[0][0] = 5;
  board[0][1] = 5;
  const game: GameDto = {
    id: "game-1",
    puzzle: cloneBoard(PUZZLE),
    board,
    difficulty: "easy",
    isComplete: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const state = {
    selected: { row: 0, col: 0 },
    conflicts: findConflicts(board),
    markedCells: { isComplete: false, isCorrect: false, hasConflicts: true,
      correctCells: [{ row: 0, col: 0 }], incorrectCells: [{ row: 0, col: 1 }] },
  };

  assert.deepEqual(cellView(game, { row: 0, col: 0 }, state), {
    value: 5, given: false, selected: true, related: false, same: true,
    conflict: true, correct: true, incorrect: false, thickRight: false, thickBottom: false,
  });
  const neighbor = cellView(game, { row: 0, col: 1 }, state);
  assert.equal(neighbor.selected, false);
  assert.equal(neighbor.related, true);
  assert.equal(neighbor.same, true);
  assert.equal(neighbor.incorrect, true);
  assert.equal(cellView(game, { row: 0, col: 2 }, state).given, true);
  assert.equal(cellView(game, { row: 0, col: 2 }, state).thickRight, true);
  assert.equal(cellView(game, { row: 2, col: 0 }, state).thickBottom, true);
});

test("game labels, clock, and result tone are derived from typed values", () => {
  assert.equal(difficultyLabel("hard"), "Сложно");
  assert.equal(gameModeLabel("lives"), "На жизни");
  assert.equal(gameTimeLabel("relaxed", 125, 30), "Время игры: 02:05");
  assert.equal(gameTimeLabel("timed", 125, 30), "Осталось: 00:30");
  const incomplete = { isComplete: false, isCorrect: false, hasConflicts: false, correctCells: [], incorrectCells: [] };
  assert.equal(checkResultTone(incomplete), "info");
  assert.equal(checkResultTone({ ...incomplete, incorrectCells: [{ row: 0, col: 0 }] }), "error");
  assert.equal(checkResultTone({ ...incomplete, isCorrect: true, isComplete: true }), "success");
});
