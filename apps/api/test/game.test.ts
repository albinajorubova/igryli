import assert from "node:assert/strict";
import test from "node:test";
import { boardSchema, cloneBoard, soloSnapshotSchema } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import { gameRepository } from "../src/modules/game/game.repository";
import { gameService } from "../src/modules/game/game.service";
import { HttpStatus } from "../src/lib/http-status";

process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");

function persistedGame() {
  return {
    id: "game-1",
    puzzle: cloneBoard(PUZZLE),
    board: cloneBoard(PUZZLE),
    solution: cloneBoard(SOLUTION),
    difficulty: "easy",
    mode: "solo",
    revision: 0,
    isComplete: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  };
}

test("malformed and empty JSON return a safe validation error", async (t) => {
  const app = await buildApp();
  t.after(() => app.close());
  for (const payload of ['{"token":"private",', ""]) {
    const response = await app.inject({
      method: "POST", url: "/api/rooms", headers: { "content-type": "application/json" }, payload,
    });
    assert.equal(response.statusCode, HttpStatus.BAD_REQUEST);
    assert.equal(response.json().error, "validation_error");
    assert.doesNotMatch(response.body, /private/);
  }
});

test("routes reject malformed boards before persistence", async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const create = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "unknown" } });
  assert.equal(create.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal(create.json().error, "validation_error");

  const save = await app.inject({ method: "PATCH", url: "/api/games/game-1", payload: { board: [[1]] } });
  assert.equal(save.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal(save.json().error, "validation_error");

  const invalidRevision = await app.inject({
    method: "PATCH", url: "/api/games/game-1", payload: { board: PUZZLE, revision: 2_147_483_648 },
  });
  assert.equal(invalidRevision.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal(invalidRevision.json().error, "validation_error");

  const invalidValue = cloneBoard(PUZZLE) as number[][];
  invalidValue[0][0] = 10;
  const check = await app.inject({ method: "POST", url: "/api/games/game-1/check", payload: { board: invalidValue } });
  assert.equal(check.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal(check.json().error, "validation_error");
});

test("save rejects an edited given without writing to the database", async (t) => {
  t.mock.method(gameRepository, "findById", async () => persistedGame());
  let writes = 0;
  t.mock.method(gameRepository, "saveBoard", async () => {
    writes += 1;
    return persistedGame();
  });

  const board = cloneBoard(PUZZLE);
  board[0][2] = board[0][2] === 1 ? 2 : 1;
  await assert.rejects(gameService.save("game-1", board, 0), (error: unknown) =>
    typeof error === "object" && error !== null && "statusCode" in error && error.statusCode === HttpStatus.BAD_REQUEST,
  );
  assert.equal(writes, 0);
});

test("solo check recognizes a solved board without changing the saved game", async (t) => {
  t.mock.method(gameRepository, "findById", async () => persistedGame());
  const save = t.mock.method(gameRepository, "saveBoard", async () => persistedGame());

  const result = await gameService.check("game-1", cloneBoard(SOLUTION));
  assert.equal(result.isComplete, true);
  assert.equal(result.isCorrect, true);
  assert.equal(result.hasConflicts, false);
  assert.deepEqual(result.incorrectCells, []);
  assert.equal(save.mock.callCount(), 0);
});

test("room check reads the stored board without writing an older snapshot", async (t) => {
  t.mock.method(gameRepository, "findById", async () => ({
    ...persistedGame(), mode: "duo", board: cloneBoard(SOLUTION), revision: 7,
  }));
  t.mock.method(gameRepository, "findPlayer", async () => ({ seat: 1 }));
  let writes = 0;
  t.mock.method(gameRepository, "saveBoard", async () => {
    writes += 1;
    return persistedGame();
  });
  const result = await gameService.check("game-1", undefined, "credential");
  assert.equal(result.isCorrect, true);
  assert.equal(writes, 0);
});

test("game response contains the public board but no solution", async (t) => {
  t.mock.method(gameRepository, "findById", async () => persistedGame());
  const app = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/api/games/game-1" });
  assert.equal(response.statusCode, HttpStatus.OK);
  assert.equal(soloSnapshotSchema.safeParse(response.json()).success, true);
  assert.deepEqual(boardSchema.parse(response.json().board), PUZZLE);
  assert.equal(Object.hasOwn(response.json(), "solution"), false);
});

test("unexpected persistence errors do not leak details to the client", async (t) => {
  t.mock.method(gameRepository, "findById", async () => {
    throw new Error("private database connection string");
  });
  const app = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/api/games/game-1" });
  assert.equal(response.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
  assert.deepEqual(response.json(), { error: "internal_error", message: "Internal server error" });
});
