import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { cloneBoard, duoCreateResponseSchema, gameSettingsSchema, soloCreateResponseSchema, soloSnapshotSchema } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");
const { prisma } = await import("../src/lib/prisma");

test("solved games retain their board and finish time when replayed", {
  skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration",
}, async (t) => {
  const app = await buildApp();
  const ids: string[] = [];
  t.after(async () => {
    await prisma.game.deleteMany({ where: { id: { in: ids } } });
    await app.close();
    await prisma.$disconnect();
  });
  const puzzleData = { difficulty: "easy", puzzle: PUZZLE, solution: SOLUTION };
  const settings = gameSettingsSchema.parse({ difficulty: "easy", playMode: "lives", feedbackMode: "always" });
  const solo = await prisma.game.create({ data: { ...puzzleData, board: PUZZLE, settings } });
  ids.push(solo.id);
  const replay = (id: string, playerCredential?: string) =>
    app.inject({ method: "POST", url: `/api/games/${id}/replay`, payload: { playerCredential } });
  const save = (board: typeof PUZZLE, revision: number) =>
    app.inject({ method: "PATCH", url: `/api/games/${solo.id}`, payload: { board, revision } });

  assert.equal((await replay(solo.id)).json().error, "game_not_complete");
  const saved = await save(SOLUTION, 0);
  assert.equal(saved.statusCode, 200);
  const completed = soloSnapshotSchema.parse(saved.json());
  const persisted = await prisma.game.findUniqueOrThrow({ where: { id: solo.id } });
  assert.equal(persisted.completedAt?.toISOString(), completed.updatedAt);
  assert.deepEqual((await save(SOLUTION, 0)).json(), completed);
  assert.deepEqual((await save(SOLUTION, 1)).json(), completed);
  const reset = await save(PUZZLE, 1);
  assert.equal(reset.statusCode, 409);
  assert.equal(reset.json().error, "game_complete");
  const fresh = await replay(solo.id);
  assert.equal(fresh.statusCode, 201);
  assert.equal(fresh.headers["cache-control"], "no-store");
  const repeated = soloCreateResponseSchema.parse(fresh.json()).snapshot;
  ids.push(repeated.id);
  assert.notEqual(repeated.id, solo.id);
  assert.deepEqual(repeated.board, PUZZLE);
  assert.deepEqual(repeated.settings, settings);
  assert.equal(repeated.isComplete, false);
  assert.equal(repeated.revision, 0);
  assert.deepEqual((await app.inject({ url: `/api/games/${solo.id}` })).json(), completed);

  const board = cloneBoard(SOLUTION);
  board[0][0] = 0;
  const key = randomBytes(32).toString("base64url");
  const room = await prisma.game.create({ data: { ...puzzleData, board, settings, mode: "duo", remainingLives: 1,
    players: { create: { seat: 1, credentialHash: createHash("sha256").update(key).digest("hex") } },
  } });
  ids.push(room.id);
  const move = await app.inject({
    method: "PATCH", url: `/api/games/${room.id}/cells`, headers: { authorization: `Bearer ${key}` },
    payload: { row: 0, col: 0, value: 5, expectedValue: 0, mutationId: randomUUID() },
  });
  assert.equal(move.statusCode, 200);
  assert.equal((await replay(room.id)).statusCode, 401);
  const replayedRoom = duoCreateResponseSchema.parse((await replay(room.id, key)).json());
  ids.push(replayedRoom.snapshot.id);
  assert.notEqual(replayedRoom.playerCredential, key);
  assert.deepEqual(replayedRoom.snapshot.board, PUZZLE);
  assert.equal(replayedRoom.snapshot.remainingLives, 3);
  assert.equal(replayedRoom.snapshot.players.length, 1);
  const finishedRoom = await prisma.game.findUniqueOrThrow({ where: { id: room.id } });
  assert.equal(finishedRoom.completedAt?.toISOString(), move.json().completedAt);
  assert.equal(finishedRoom.remainingLives, 1);
  assert.deepEqual(finishedRoom.board, SOLUTION);
});
