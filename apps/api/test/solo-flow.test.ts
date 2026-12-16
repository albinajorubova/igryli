import assert from "node:assert/strict";
import test from "node:test";
import { cloneBoard, soloSnapshotSchema, type Board, type GameSettings } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import type { GameRecord } from "../src/modules/game/game.record";
import { gameRepository } from "../src/modules/game/game.repository";
import { HttpStatus } from "../src/lib/http-status";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? process.env.DATABASE_URL ?? "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");
const { prisma } = await import("../src/lib/prisma");

test("solo HTTP flow creates, saves, reloads, checks, resets and completes without a credential", async (t) => {
  let persisted: GameRecord = {
    id: "solo-flow",
    puzzle: cloneBoard(PUZZLE),
    board: cloneBoard(PUZZLE),
    solution: cloneBoard(SOLUTION),
    difficulty: "easy",
    mode: "solo",
    revision: 0,
    remainingLives: 3,
    settings: null,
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
  t.mock.method(gameRepository, "saveBoard", async (_id, board, isComplete, revision) => {
    writes += 1;
    assert.equal(revision, persisted.revision);
    persisted = { ...persisted, board: cloneBoard(board), isComplete, revision: revision + 1 };
    return persisted;
  });
  const app = await buildApp();
  t.after(() => app.close());

  const settings = { difficulty: "easy", playMode: "timed", feedbackMode: "check", hints: true };
  const created = await app.inject({ method: "POST", url: "/api/games", payload: { mode: "solo", settings } });
  assert.equal(created.statusCode, HttpStatus.CREATED);
  assert.equal(soloSnapshotSchema.safeParse(created.json()).success, true);
  assert.deepEqual(created.json().settings, settings);
  assert.equal(Object.hasOwn(created.json(), "solution"), false);

  const edited = cloneBoard(PUZZLE);
  edited[0][0] = 5;
  const save = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: edited, revision: 0 } });
  assert.equal(save.statusCode, HttpStatus.OK);
  assert.equal(save.json().revision, 1);
  const reloaded = await app.inject({ method: "GET", url: "/api/games/solo-flow" });
  assert.deepEqual(reloaded.json().board, edited);
  assert.deepEqual(reloaded.json().settings, settings);

  const checked = await app.inject({ method: "POST", url: "/api/games/solo-flow/check", payload: { board: edited } });
  assert.equal(checked.statusCode, HttpStatus.OK);
  assert.equal(checked.json().isCorrect, false);

  const changedGiven = cloneBoard(edited);
  changedGiven[0][2] = 1;
  const rejected = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: changedGiven, revision: 1 } });
  assert.equal(rejected.statusCode, HttpStatus.BAD_REQUEST);
  assert.deepEqual(persisted.board, edited);

  const reset = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: PUZZLE, revision: 1 } });
  assert.equal(reset.statusCode, HttpStatus.OK);
  const afterReset = await app.inject({ method: "GET", url: "/api/games/solo-flow" });
  assert.deepEqual(afterReset.json().board, PUZZLE);

  const solved = await app.inject({ method: "PATCH", url: "/api/games/solo-flow", payload: { board: SOLUTION, revision: 2 } });
  assert.equal(solved.statusCode, HttpStatus.OK);
  const complete = await app.inject({ method: "POST", url: "/api/games/solo-flow/check", payload: { board: SOLUTION } });
  assert.equal(complete.json().isCorrect, true);
  assert.equal(complete.json().isComplete, true);
  const final = await app.inject({ method: "GET", url: "/api/games/solo-flow" });
  assert.equal(final.json().isComplete, true);
  assert.deepEqual(final.json().board, SOLUTION);
  assert.equal(writes, 3);
});

test("concurrent solo saves preserve the winner and a stale check cannot overwrite it", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  let id: string | undefined;
  t.after(async () => {
    if (id) await prisma.game.delete({ where: { id } });
    await app.close();
    await prisma.$disconnect();
  });
  const game = await prisma.game.create({ data: { difficulty: "easy", puzzle: PUZZLE, board: PUZZLE, solution: SOLUTION } });
  id = game.id;
  const url = `/api/games/${id}`;
  const save = (board: Board, revision?: number) => app.inject({ method: "PATCH", url, payload: { board, revision } });
  const first = cloneBoard(PUZZLE);
  first[0][0] = 5;
  const second = cloneBoard(PUZZLE);
  second[0][1] = 3;

  assert.equal((await save(first)).statusCode, HttpStatus.BAD_REQUEST);
  const saves = await Promise.all([save(first, 0), save(second, 0)]);
  assert.deepEqual(saves.map((response) => response.statusCode).sort(), [HttpStatus.OK, HttpStatus.CONFLICT]);
  const winner = soloSnapshotSchema.parse(saves.find((response) => response.statusCode === HttpStatus.OK)?.json());
  assert.equal(winner.revision, 1);
  assert.equal(saves.find((response) => response.statusCode === HttpStatus.CONFLICT)?.json().error, "stale_board");

  const retry = await save(winner.board, 0);
  assert.equal(retry.statusCode, HttpStatus.OK);
  assert.equal(retry.json().revision, 1);
  assert.equal((await save(PUZZLE, 0)).statusCode, HttpStatus.CONFLICT);

  const checked = await app.inject({ method: "POST", url: `${url}/check`, payload: { board: SOLUTION } });
  assert.equal(checked.statusCode, HttpStatus.OK);
  assert.equal(checked.json().isCorrect, true);
  const current = soloSnapshotSchema.parse((await app.inject({ method: "GET", url })).json());
  assert.deepEqual(current.board, winner.board);
  assert.equal(current.isComplete, false);
  assert.equal(current.revision, 1);

  const resolved = await save(SOLUTION, current.revision);
  assert.equal(resolved.statusCode, HttpStatus.OK);
  assert.equal(resolved.json().isComplete, true);
  assert.equal(resolved.json().revision, 2);
});
