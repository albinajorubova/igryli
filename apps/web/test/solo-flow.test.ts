import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { boardsEqual, cloneBoard, type Board, type GameDto } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import { gameApi } from "@/entities/game/api/game";
import { useGameStore } from "@/entities/game/model/store";

function gameDto(board: Board): GameDto {
  return {
    id: "solo-flow",
    puzzle: cloneBoard(PUZZLE),
    board: cloneBoard(board),
    difficulty: "easy",
    revision: 0,
    isComplete: boardsEqual(board, SOLUTION),
    createdAt: "2026-11-18T12:00:00.000Z",
    updatedAt: "2026-11-18T12:00:00.000Z",
  };
}

test("solo store creates, edits, reloads, checks, resets and stops editing on completion", async (t) => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    },
  });
  setActivePinia(createPinia());
  const store = useGameStore();
  let serverBoard = cloneBoard(PUZZLE);
  let writes = 0;
  const playerCredential = "a".repeat(43);
  t.mock.method(gameApi, "create", async () => ({ snapshot: { ...gameDto(serverBoard), mode: "solo" as const }, playerCredential }));
  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    writes += 1;
    serverBoard = cloneBoard(board);
    return gameDto(serverBoard);
  });
  t.mock.method(gameApi, "check", async (_id: string, board: Board) => {
    assert.deepEqual(board, serverBoard);
    const correct = boardsEqual(board, SOLUTION);
    return { isComplete: correct, isCorrect: correct, hasConflicts: false, correctCells: [], incorrectCells: [] };
  });

  assert.equal(await store.start({ difficulty: "easy" }), "solo-flow");
  assert.equal(values.get("sudoku-solo-player:solo-flow"), playerCredential);
  assert.equal(store.canEdit, true);
  store.select({ row: 0, col: 2 });
  await store.setValue(1);
  assert.equal(writes, 0);
  assert.equal(store.game?.board[0][2], PUZZLE[0][2]);

  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  await store.load("solo-flow");
  assert.equal(store.game?.board[0][0], 5);
  await store.check();
  assert.equal(store.game?.isComplete, false);
  await store.reset();
  await store.load("solo-flow");
  assert.deepEqual(store.game?.board, PUZZLE);

  for (const [row, col, value] of [[0, 0, 5], [0, 1, 3], [1, 0, 6]] as const) {
    store.select({ row, col });
    await store.setValue(value);
  }
  await store.check();
  assert.equal(store.game?.isComplete, true);
  assert.equal(store.canEdit, false);
  assert.deepEqual(serverBoard, SOLUTION);
  const completedWrites = writes;
  store.select({ row: 0, col: 0 });
  await store.setValue(0);
  await store.reset();
  assert.equal(writes, completedWrites);
  assert.deepEqual(serverBoard, SOLUTION);
  t.mock.method(gameApi, "replay", async (id) => {
    assert.equal(id, "solo-flow");
    return { snapshot: { ...gameDto(PUZZLE), id: "repeat", mode: "solo" as const }, playerCredential };
  });
  assert.equal(await store.replay(), "repeat");
  assert.equal(values.get("sudoku-solo-player:repeat"), playerCredential);
  assert.equal(store.game?.id, "solo-flow");
});
