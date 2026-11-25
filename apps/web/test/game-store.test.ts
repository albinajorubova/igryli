import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, type Board, type GameDto } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { useGameStore } from "@/entities/game/model/store";
import { gameApi } from "@/entities/game/api/game";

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
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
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

test("failed save retains the last edit and an explicit retry persists it", async (t) => {
  const store = prepareStore();
  let serverBoard = cloneBoard(PUZZLE);
  let attempts = 0;
  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary outage");
    serverBoard = cloneBoard(board);
    return gameDto(serverBoard);
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(store.saveError, true);
  assert.equal(store.messageTone, "error");
  assert.equal(store.game?.board[0][0], 5);
  assert.match(store.message, /Не удалось сохранить/);
  await store.setValue(5);
  assert.equal(attempts, 1);
  await store.retrySave();
  assert.equal(store.saveError, false);
  assert.equal(store.messageTone, "success");
  await store.load("game-1");

  assert.equal(store.game?.board[0][0], 5);
});

test("a failed in-flight save retries the latest queued edit", async (t) => {
  const store = prepareStore();
  let releaseFirst: (() => void) | undefined;
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  let attempts = 0;
  let serverBoard = cloneBoard(PUZZLE);
  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    attempts += 1;
    if (attempts === 1) {
      await firstGate;
      throw new Error("temporary outage");
    }
    serverBoard = cloneBoard(board);
    return gameDto(serverBoard);
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  const first = store.setValue(5);
  const second = store.setValue(3);
  releaseFirst?.();
  await Promise.all([first, second]);
  assert.equal(store.saveError, true);
  assert.equal(store.game?.board[0][0], 3);
  await store.retrySave();
  assert.equal(serverBoard[0][0], 3);
  assert.equal(attempts, 2);
});

test("reloading the saved board discards a failed local edit", async (t) => {
  const store = prepareStore();
  t.mock.method(gameApi, "get", async () => gameDto());
  t.mock.method(gameApi, "save", async () => { throw new Error("offline"); });
  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(store.saveError, true);
  await store.reloadSaved();
  assert.equal(store.saveError, false);
  assert.equal(store.game?.board[0][0], 0);
});

test("check waits for the latest board save before asking the server", async (t) => {
  const store = prepareStore();
  let releaseSave: (() => void) | undefined;
  const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
  const events: string[] = [];
  t.mock.method(gameApi, "get", async () => gameDto());
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    events.push(`save:${board[0][0]}`);
    await saveGate;
    return gameDto(board);
  });
  t.mock.method(gameApi, "check", async (_id: string, board: Board) => {
    events.push(`check:${board[0][0]}`);
    return { isCorrect: false, isComplete: false, hasConflicts: false, correctCells: [], incorrectCells: [] };
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  const edit = store.setValue(5);
  const check = store.check();
  assert.deepEqual(events, ["save:5"]);
  releaseSave?.();
  await Promise.all([edit, check]);
  assert.deepEqual(events, ["save:5", "check:5"]);
});

test("reset restores givens on the server before resetting the session", async (t) => {
  const store = prepareStore();
  const edited = cloneBoard(PUZZLE);
  edited[0][0] = 5;
  let releaseSave: (() => void) | undefined;
  const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
  let serverBoard = cloneBoard(edited);
  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    await saveGate;
    serverBoard = cloneBoard(board);
    return gameDto(board);
  });

  await store.load("game-1");
  const reset = store.reset();
  assert.equal(store.game?.board[0][0], 0);
  assert.equal(serverBoard[0][0], 5);
  releaseSave?.();
  await reset;
  await store.load("game-1");
  assert.deepEqual(store.game?.board, PUZZLE);
});

test("a failed reset completes only after retry saves the original puzzle", async (t) => {
  const store = prepareStore();
  const edited = cloneBoard(PUZZLE);
  edited[0][0] = 5;
  let serverBoard = cloneBoard(edited);
  let attempts = 0;
  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    attempts += 1;
    if (attempts === 1) throw new Error("offline");
    serverBoard = cloneBoard(board);
    return gameDto(board);
  });

  await store.load("game-1");
  await store.reset();
  assert.equal(store.saveError, true);
  assert.equal(serverBoard[0][0], 5);
  assert.equal(localStorage.getItem("sudoku-play-game-1"), null);
  await store.retrySave();
  assert.deepEqual(serverBoard, PUZZLE);
  assert.equal(store.saveError, false);
  assert.notEqual(localStorage.getItem("sudoku-play-game-1"), null);
});

test("failed loading clears the previously opened game", async (t) => {
  const store = prepareStore();
  t.mock.method(gameApi, "get", async (id: string) => {
    if (id === "missing") throw new Error("not found");
    return gameDto();
  });
  await store.load("game-1");
  await assert.rejects(store.load("missing"));
  assert.equal(store.game, null);
  assert.equal(store.status, "error");
});

test("a late response cannot replace a newly opened game", async (t) => {
  const store = prepareStore();
  let releaseFirst: (() => void) | undefined;
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  t.mock.method(gameApi, "get", async (id: string) => {
    if (id === "older") await firstGate;
    return { ...gameDto(), id };
  });
  const older = store.load("older");
  await store.load("newer");
  releaseFirst?.();
  await older;
  assert.equal(store.game?.id, "newer");
  assert.equal(store.status, "ready");
});

test("solo reload uses persisted game settings when local preferences are absent", async (t) => {
  const store = prepareStore();
  t.mock.method(gameApi, "get", async () => ({
    ...gameDto(), mode: "solo" as const, revision: 0,
    settings: { difficulty: "easy" as const, playMode: "timed" as const, feedbackMode: "check" as const, hints: true },
  }));

  await store.load("game-1");
  assert.equal(store.playMode, "timed");
  assert.equal(store.feedbackMode, "check");
  assert.equal(store.showHints, true);
});
