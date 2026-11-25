import assert from "node:assert/strict";
import test from "node:test";
import { cloneBoard, soloSnapshotSchema, type GameSettings } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import type { GameRecord } from "../src/modules/game/game.record";
import { gameRepository } from "../src/modules/game/game.repository";

process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");

test("solo HTTP flow creates, saves, reloads, checks, resets and completes without a credential", async (t) => {
  let persisted: GameRecord = {
    id: "solo-flow",
    puzzle: cloneBoard(PUZZLE),
    board: cloneBoard(PUZZLE),
    solution: cloneBoard(SOLUTION),
    difficulty: "easy",
    mode: "solo",
    revision: 0,
    inviteTokenHash: null,
    inviteRedeemedAt: null,
    isComplete: false,
    createdAt: new Date("2026-11-18T12:00:00.000Z"),
    updatedAt: new Date("2026-11-18T12:00:00.000Z"),
  };
  let writes = 0;
  t.mock.method(gameRepository, "create", async (_generated, settings: GameSettings) => {
    persisted = { ...persisted, settings };
    return persisted;
  });
  t.mock.method(gameRepository, "findById", async (id) => id === persisted.id ? persisted : null);
  t.mock.method(gameRepository, "saveBoard", async (_id, board, isComplete) => {
    writes += 1;
    persisted = { ...persisted, board: cloneBoard(board), isComplete };
    return persisted;
  });
  const app = await buildApp();
  t.after(() => app.close());

  const settings = { difficulty: "easy", playMode: "timed", feedbackMode: "check", hints: true };
  const created = await app.inject({ method: "POST", url: "/api/games", payload: { mode: "solo", settings } });
  assert.equal(created.statusCode, 201);
  assert.equal(soloSnapshotSchema.safeParse(created.json()).success, true);
  assert.deepEqual(created.json().settings, settings);
  assert.equal(Object.hasOwn(created.json(), "solution"), false);

  const edited = cloneBoard(PUZZLE);
  edited[0][0] = 5;
  const save = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: edited } });
  assert.equal(save.statusCode, 200);
  const reloaded = await app.inject({ method: "GET", url: "/api/games/solo-flow" });
  assert.deepEqual(reloaded.json().board, edited);
  assert.deepEqual(reloaded.json().settings, settings);

  const checked = await app.inject({ method: "POST", url: "/api/games/solo-flow/check", payload: { board: edited } });
  assert.equal(checked.statusCode, 200);
  assert.equal(checked.json().isCorrect, false);

  const changedGiven = cloneBoard(edited);
  changedGiven[0][2] = 1;
  const rejected = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: changedGiven } });
  assert.equal(rejected.statusCode, 400);
  assert.deepEqual(persisted.board, edited);

  const reset = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: PUZZLE } });
  assert.equal(reset.statusCode, 200);
  const afterReset = await app.inject({ method: "GET", url: "/api/games/solo-flow" });
  assert.deepEqual(afterReset.json().board, PUZZLE);

  const solved = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: SOLUTION } });
  assert.equal(solved.statusCode, 200);
  const complete = await app.inject({ method: "POST", url: "/api/games/solo-flow/check", payload: { board: SOLUTION } });
  assert.equal(complete.json().isCorrect, true);
  assert.equal(complete.json().isComplete, true);
  const final = await app.inject({ method: "GET", url: "/api/games/solo-flow" });
  assert.equal(final.json().isComplete, true);
  assert.deepEqual(final.json().board, SOLUTION);
  assert.equal(writes, 3);
});
