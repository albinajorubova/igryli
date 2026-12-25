import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { cloneBoard, gameSettingsSchema, replayGameResponseSchema, roomSnapshotSchema, soloCreateResponseSchema, soloSnapshotSchema } from "@sudoku/shared";
import { PUZZLE, SOLUTION } from "../../../packages/shared/test/fixtures";
import { HttpStatus } from "../src/lib/http-status";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");
const { prisma } = await import("../src/lib/prisma");

test("solved games retain their board and finish time when replayed", {
  skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration",
}, async (t) => {
  const app = await buildApp();
  const ids: string[] = [];
  let roomId: string | undefined;
  t.after(async () => {
    await prisma.game.deleteMany({ where: { id: { in: ids } } });
    if (roomId) await prisma.room.delete({ where: { id: roomId } });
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
  assert.equal(saved.statusCode, HttpStatus.OK);
  const completed = soloSnapshotSchema.parse(saved.json());
  const persisted = await prisma.game.findUniqueOrThrow({ where: { id: solo.id } });
  assert.equal(persisted.completedAt?.toISOString(), completed.updatedAt);
  assert.deepEqual((await save(SOLUTION, 0)).json(), completed);
  assert.deepEqual((await save(SOLUTION, 1)).json(), completed);
  const reset = await save(PUZZLE, 1);
  assert.equal(reset.statusCode, HttpStatus.CONFLICT);
  assert.equal(reset.json().error, "game_complete");
  const fresh = await replay(solo.id);
  assert.equal(fresh.statusCode, HttpStatus.CREATED);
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
  const friendKey = randomBytes(32).toString("base64url");
  const wrapper = await prisma.room.create({ data: {
    players: { create: [key, friendKey].map((token, index) => ({ seat: index + 1, credentialHash: createHash("sha256").update(token).digest("hex") })) },
  } });
  roomId = wrapper.id;
  const room = await prisma.game.create({ data: { ...puzzleData, id: wrapper.id, board, settings, mode: "duo", remainingLives: 1,
    room: { connect: { id: wrapper.id } }, currentInRoom: { connect: { id: wrapper.id } },
  } });
  ids.push(room.id);
  const move = await app.inject({
    method: "PATCH", url: `/api/games/${room.id}/cells`, headers: { authorization: `Bearer ${key}` },
    payload: { row: 0, col: 0, value: 5, expectedValue: 0, mutationId: randomUUID() },
  });
  assert.equal(move.statusCode, HttpStatus.OK);
  assert.equal((await replay(room.id)).statusCode, HttpStatus.UNAUTHORIZED);
  const repeats = await Promise.all([replay(room.id, key), replay(room.id, friendKey)]);
  assert.deepEqual(repeats.map(({ statusCode }) => statusCode), [HttpStatus.CREATED, HttpStatus.CREATED]);
  const [first, second] = repeats.map((response) => replayGameResponseSchema.parse(response.json()));
  ids.push(first.snapshot.id);
  const replayedRoom = roomSnapshotSchema.parse(first.snapshot);
  assert.notEqual(replayedRoom.id, room.id);
  assert.equal(replayedRoom.roomId, wrapper.id);
  assert.equal(second.snapshot.id, replayedRoom.id);
  assert.equal(Object.hasOwn(first, "inviteToken"), false);
  assert.equal(Object.hasOwn(first, "playerCredential"), false);
  assert.deepEqual(replayedRoom.board, PUZZLE);
  assert.equal(replayedRoom.remainingLives, 3);
  assert.equal(replayedRoom.players.length, 2);
  assert.equal(await prisma.game.count({ where: { roomId: wrapper.id } }), 2);
  for (const [index, token] of [key, friendKey].entries()) {
    const active = await app.inject({ url: `/api/games/${wrapper.id}`, headers: { authorization: `Bearer ${token}` } });
    assert.equal(active.json().id, replayedRoom.id);
    assert.equal(active.json().selfSeat, index + 1);
  }
  const history = await app.inject({ url: `/api/games/${room.id}?history=1`, headers: { authorization: `Bearer ${friendKey}` } });
  assert.equal(history.json().id, room.id);
  assert.deepEqual(history.json().board, SOLUTION);
  const lateMove = await app.inject({
    method: "PATCH", url: `/api/games/${room.id}/cells`, headers: { authorization: `Bearer ${friendKey}` },
    payload: { row: 0, col: 0, value: 0, expectedValue: 5, mutationId: randomUUID() },
  });
  assert.equal(lateMove.json().error, "game_complete");
  const nextMove = await app.inject({
    method: "PATCH", url: `/api/games/${replayedRoom.id}/cells`, headers: { authorization: `Bearer ${friendKey}` },
    payload: { row: 0, col: 0, value: 5, expectedValue: 0, mutationId: randomUUID() },
  });
  assert.equal(nextMove.statusCode, HttpStatus.OK);
  const validRead = (token: string) => app.inject({ url: `/api/games/${wrapper.id}`, headers: { authorization: `Bearer ${token}` } });
  const firstMove = { gameId: room.id, revision: 1, actorSeat: 1, row: 0, col: 0, value: 5 };
  assert.deepEqual(replayedRoom.moves, [firstMove]);
  const guestRead = await validRead(friendKey);
  assert.equal(guestRead.headers["cache-control"], "no-store");
  assert.deepEqual(roomSnapshotSchema.parse(guestRead.json()).moves, [
    { ...firstMove, gameId: replayedRoom.id, actorSeat: 2 },
    firstMove,
  ]);
  assert.deepEqual(roomSnapshotSchema.parse((await validRead(key)).json()).moves, guestRead.json().moves);
  const finishedRoom = await prisma.game.findUniqueOrThrow({ where: { id: room.id } });
  assert.equal(finishedRoom.completedAt?.toISOString(), move.json().completedAt);
  assert.equal(finishedRoom.remainingLives, 1);
  assert.deepEqual(finishedRoom.board, SOLUTION);
});
