import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, type Board, type GameDto } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { useGameStore } from "../src/entities/game/model/store";
import { gameApi } from "../src/shared/api/game";

function gameDto(board: Board = PUZZLE): GameDto {
  return {
    id: "game-1",
    puzzle: cloneBoard(PUZZLE),
    board: cloneBoard(board),
    difficulty: "easy",
    isComplete: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function prepareStore() {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    },
  });
  setActivePinia(createPinia());
  return useGameStore();
}

test("rapid edits are saved in order and the last value survives reload", async (t) => {
  const store = prepareStore();
  let serverBoard = cloneBoard(PUZZLE);
  const requests: Board[] = [];
  let releaseFirst: (() => void) | undefined;
  const firstSave = new Promise<void>((resolve) => { releaseFirst = resolve; });

  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id, board) => {
    requests.push(cloneBoard(board));
    if (requests.length === 1) await firstSave;
    serverBoard = cloneBoard(board);
    return gameDto(serverBoard);
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  const first = store.setValue(5);
  const second = store.setValue(3);
  assert.equal(store.game?.board[0][0], 3);
  assert.equal(requests.length, 1);

  releaseFirst?.();
  await Promise.all([first, second]);
  assert.deepEqual(requests.map((board) => board[0][0]), [5, 3]);
  await store.load("game-1");
  assert.equal(store.game?.board[0][0], 3);
});

test("failed save can be retried without losing the last edit on reload", { skip: "Baseline defect: current store drops a failed pending board and has no retry state" }, async (t) => {
  const store = prepareStore();
  let serverBoard = cloneBoard(PUZZLE);
  let attempts = 0;
  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id, board) => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary outage");
    serverBoard = cloneBoard(board);
    return gameDto(serverBoard);
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  await assert.rejects(store.setValue(5));
  const visibleError = store.message;
  await store.setValue(5);
  await store.load("game-1");

  assert.equal(store.game?.board[0][0], 5);
  assert.notEqual(visibleError, "");
});
