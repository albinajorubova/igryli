import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, gameSettingsSchema, type Board, type GameDto } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import { useGameStore } from "@/entities/game/model/store";
import { gameApi } from "@/entities/game/api/game";

function gameDto(board: Board = PUZZLE, revision = 0): GameDto {
  return {
    id: "game-1",
    puzzle: cloneBoard(PUZZLE),
    board: cloneBoard(board),
    difficulty: "easy",
    revision,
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

test("a confirmed solution drops edits queued while the final save was in flight", async (t) => {
  const store = prepareStore();
  const almostSolved = cloneBoard(SOLUTION);
  almostSolved[0][0] = 0;
  const initial = gameDto(almostSolved);
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  t.mock.method(gameApi, "get", async () => ({ ...initial, mode: "solo" as const }));
  const save = t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    await gate;
    assert.deepEqual(board, SOLUTION);
    return { ...initial, board, isComplete: true, revision: 1, updatedAt: "2026-01-01T00:02:10.000Z" };
  });
  await store.load(initial.id);
  store.select({ row: 0, col: 0 });
  const finish = store.setValue(5);
  const lateEdit = store.setValue(1);
  release?.();
  await Promise.all([finish, lateEdit]);
  assert.equal(save.mock.callCount(), 1);
  assert.deepEqual(store.game?.board, SOLUTION);
  assert.equal(store.canEdit, false);
  assert.equal(store.elapsedSeconds, 130);
});

test("rapid edits are saved in order and the last value survives reload", async (t) => {
  const store = prepareStore();
  let serverBoard = cloneBoard(PUZZLE);
  const requests: Board[] = [];
  const revisions: number[] = [];
  let releaseFirst: (() => void) | undefined;
  const firstSave = new Promise<void>((resolve) => { releaseFirst = resolve; });

  t.mock.method(gameApi, "get", async () => gameDto(serverBoard));
  t.mock.method(gameApi, "save", async (_id: string, board: Board, revision: number) => {
    requests.push(cloneBoard(board));
    revisions.push(revision);
    if (requests.length === 1) await firstSave;
    serverBoard = cloneBoard(board);
    return gameDto(serverBoard, revision + 1);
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
  assert.deepEqual(revisions, [0, 1]);
  await store.load("game-1");
  assert.equal(store.game?.board[0][0], 3);
});

test("solo lives checks and saves one entry before allowing a correction", async (t) => {
  const store = prepareStore();
  const settings = gameSettingsSchema.parse({ difficulty: "easy", playMode: "lives", feedbackMode: "always" });
  let releaseCheck!: () => void;
  const checkGate = new Promise<void>((resolve) => { releaseCheck = resolve; });
  let releaseSave!: () => void;
  const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
  let saveStarted!: () => void;
  const saving = new Promise<void>((resolve) => { saveStarted = resolve; });
  t.mock.method(gameApi, "get", async () => ({ ...gameDto(), mode: "solo" as const, settings }));
  const save = t.mock.method(gameApi, "save", async (_id: string, board: Board, revision: number) => {
    saveStarted();
    await saveGate;
    return gameDto(board, revision + 1);
  });
  t.mock.method(gameApi, "check", async (_id: string, board: Board) => {
    const wrong = board[0][0] === 4;
    if (wrong) await checkGate;
    return { isCorrect: false, isComplete: false, hasConflicts: false, correctCells: [],
      incorrectCells: wrong ? [{ row: 0, col: 0 }] : [] };
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  const first = store.setValue(4);
  assert.equal(store.canEdit, false);
  assert.equal(store.pendingSoloSave, true);
  await store.setValue(5);
  assert.equal(store.game?.board[0][0], 4);
  assert.equal(save.mock.callCount(), 0);

  releaseCheck();
  await saving;
  assert.equal(store.pendingSoloSave, true);
  await store.setValue(5);
  assert.equal(store.game?.board[0][0], 4);
  releaseSave();
  await first;
  assert.equal(store.pendingSoloSave, false);
  assert.equal(store.lives, 2);
  assert.equal(localStorage.getItem("sudoku-lives-game-1"), "2");
  assert.equal(store.cells[0][0].incorrect, true);

  await store.setValue(5);
  assert.equal(store.game?.board[0][0], 5);
  assert.equal(store.lives, 2);
  assert.equal(save.mock.callCount(), 2);
});

test("solo lives checks before saving and charges a retried save once", async (t) => {
  const store = prepareStore();
  localStorage.setItem("sudoku-lives-game-1", "1");
  const settings = gameSettingsSchema.parse({ difficulty: "easy", playMode: "lives", feedbackMode: "always" });
  let moveChecks = 0;
  t.mock.method(gameApi, "get", async () => ({ ...gameDto(), mode: "solo" as const, settings }));
  t.mock.method(gameApi, "check", async (_id: string, board: Board) => {
    const wrong = board[0][0] === 4;
    if (wrong && ++moveChecks === 1) throw new Error("check offline");
    return { isCorrect: false, isComplete: false, hasConflicts: false, correctCells: [],
      incorrectCells: wrong ? [{ row: 0, col: 0 }] : [] };
  });
  let saveAttempts = 0;
  t.mock.method(gameApi, "save", async (_id: string, board: Board) => {
    if (++saveAttempts === 1) throw new Error("save offline");
    return gameDto(board, 1);
  });

  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  await store.setValue(4);
  assert.equal(saveAttempts, 0);
  assert.equal(store.game?.board[0][0], 0);
  assert.equal(store.canEdit, true);
  assert.match(store.message, /Не удалось проверить ход/);

  await store.setValue(4);
  assert.equal(store.saveError, true);
  assert.equal(store.game?.board[0][0], 4);
  assert.equal(store.lives, 1);
  await store.retrySave();
  await store.retrySave();
  assert.equal(store.saveError, false);
  assert.equal(store.cells[0][0].incorrect, true);
  assert.equal(store.lives, 0);
  assert.equal(store.canEdit, false);
  assert.match(store.message, /Жизни закончились/);
  assert.equal(moveChecks, 2);
  assert.equal(saveAttempts, 2);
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

test("a stale solo save keeps the draft until the player reloads the newer board", async (t) => {
  const store = prepareStore();
  const newer = cloneBoard(PUZZLE);
  newer[0][1] = 3;
  const get = t.mock.method(gameApi, "get", async () => gameDto());
  const save = t.mock.method(gameApi, "save", async () => {
    throw Object.assign(new Error("conflict"), { isAxiosError: true, response: { status: 409, data: { error: "stale_board" } } });
  });
  await store.load("game-1");
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(store.saveConflict, true);
  assert.equal(store.canEdit, false);
  assert.equal(store.game?.board[0][0], 5);
  assert.match(store.message, /в другой вкладке/);
  await store.retrySave();
  assert.equal(save.mock.callCount(), 1);

  get.mock.mockImplementation(async () => gameDto(newer, 1));
  await store.reloadSaved();
  assert.equal(store.saveError, false);
  assert.equal(store.game?.revision, 1);
  assert.deepEqual(store.game?.board, newer);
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
