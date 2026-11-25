import assert from "node:assert/strict";
import test from "node:test";
import {
  boardSchema,
  boardsEqual,
  cloneBoard,
  countSolutions,
  evaluateBoard,
  fill,
  findConflicts,
  gameSettingsSchema,
  generatePuzzle,
  hasConflicts,
  isFilled,
  isGivenCell,
  solveBoard,
  SIZE,
} from "../src";
import { PUZZLE, SOLUTION } from "./fixtures";

test("board contract rejects malformed dimensions and values", () => {
  assert.equal(boardSchema.safeParse(SOLUTION).success, true);
  assert.equal(boardSchema.safeParse(SOLUTION.slice(1)).success, false);
  assert.equal(boardSchema.safeParse(SOLUTION.map((row) => row.slice(1))).success, false);

  const outOfRange: number[][] = cloneBoard(SOLUTION);
  outOfRange[0][0] = 10;
  assert.equal(boardSchema.safeParse(outOfRange).success, false);
});

test("game settings default to relaxed solo options and reject incompatible combinations", () => {
  assert.deepEqual(gameSettingsSchema.parse({ difficulty: "easy" }), {
    difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false,
  });
  assert.equal(gameSettingsSchema.safeParse({ playMode: "lives", feedbackMode: "always" }).success, true);
  assert.equal(gameSettingsSchema.safeParse({ playMode: "lives", feedbackMode: "off" }).success, false);
  assert.equal(gameSettingsSchema.safeParse({ feedbackMode: "off", hints: true }).success, false);
});

test("given cells are recognized and cloning keeps the puzzle unchanged", () => {
  assert.equal(isGivenCell(PUZZLE, 0, 0), false);
  assert.equal(isGivenCell(PUZZLE, 0, 2), true);

  const editableBoard = cloneBoard(PUZZLE);
  editableBoard[0][0] = SOLUTION[0][0];
  assert.equal(PUZZLE[0][0], 0);
});

test("conflicts mark both repeated cells in each unit and ignore empties", () => {
  const cases = [
    [{ row: 0, col: 0 }, { row: 0, col: 3 }],
    [{ row: 0, col: 0 }, { row: 3, col: 0 }],
    [{ row: 0, col: 0 }, { row: 1, col: 1 }],
  ] as const;

  for (const [first, second] of cases) {
    const board = SOLUTION.map((row) => row.map(() => 0)) as typeof SOLUTION;
    board[first.row][first.col] = 5;
    board[second.row][second.col] = 5;
    const conflicts = findConflicts(board);
    assert.equal(conflicts[first.row][first.col], true);
    assert.equal(conflicts[second.row][second.col], true);
    assert.equal(conflicts.flat().filter(Boolean).length, 2);
  }

  assert.equal(hasConflicts(PUZZLE), false);
});

test("completion requires all cells and a valid solution", () => {
  assert.equal(isFilled(PUZZLE), false);
  assert.equal(isFilled(SOLUTION), true);
  assert.equal(hasConflicts(SOLUTION), false);
  assert.equal(boardsEqual(SOLUTION, SOLUTION), true);

  const invalidFullBoard = cloneBoard(SOLUTION);
  invalidFullBoard[0][0] = invalidFullBoard[0][1];
  assert.equal(isFilled(invalidFullBoard), true);
  assert.equal(hasConflicts(invalidFullBoard), true);
  assert.equal(boardsEqual(invalidFullBoard, SOLUTION), false);
});

test("board evaluation separates correct and incorrect entries without changing the board", () => {
  const board = cloneBoard(PUZZLE);
  board[0][0] = 5;
  board[0][1] = 5;
  const result = evaluateBoard(PUZZLE, board, SOLUTION);
  assert.equal(result.isComplete, false);
  assert.equal(result.isCorrect, false);
  assert.equal(result.hasConflicts, true);
  assert.deepEqual(result.correctCells, [{ row: 0, col: 0 }]);
  assert.deepEqual(result.incorrectCells, [{ row: 0, col: 1 }]);
  assert.equal(PUZZLE[0][0], 0);
});

test("solver returns the unique solution without mutating its input", () => {
  const input = cloneBoard(PUZZLE);
  assert.deepEqual(solveBoard(input), SOLUTION);
  assert.deepEqual(input, PUZZLE);
  assert.equal(countSolutions(cloneBoard(PUZZLE), 2), 1);
});

test("generated clues form a valid puzzle with exactly one solution", () => {
  const generated = generatePuzzle("easy");
  assert.equal(generated.puzzle.length, SIZE);
  assert.equal(generated.solution.length, SIZE);
  assert.equal(boardSchema.safeParse(generated.puzzle).success, true);
  assert.equal(isFilled(generated.solution), true);
  assert.equal(hasConflicts(generated.solution), false);
  assert.equal(hasConflicts(generated.puzzle), false);

  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      if (generated.puzzle[row][col] !== 0) {
        assert.equal(generated.puzzle[row][col], generated.solution[row][col]);
      }
    }
  }
  assert.equal(countSolutions(cloneBoard(generated.puzzle), 2), 1);
});

test("solver rejects filled and partial boards with duplicate digits", () => {
  const invalid = cloneBoard(SOLUTION);
  invalid[0][0] = invalid[0][1];
  assert.equal(solveBoard(invalid), null);
  assert.equal(fill(invalid), false);
  assert.equal(countSolutions(invalid, 2), 0);

  const partial = cloneBoard(PUZZLE);
  partial[0][0] = partial[0][2];
  assert.equal(solveBoard(partial), null);
  assert.equal(countSolutions(partial, 2), 0);
});
