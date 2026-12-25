import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { boardSchema, cellMoveAckSchema, cloneBoard, duoCreateResponseSchema, joinCredentialResponseSchema, joinGameResponseSchema, roomSnapshotSchema, socketTicketResponseSchema, soloSnapshotSchema, timeLimitSeconds } from "@sudoku/shared";
import { HttpStatus } from "../src/lib/http-status";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");
const { prisma } = await import("../src/lib/prisma");
const { consumeSocketTicket } = await import("../src/modules/game/socket-ticket");

test("room creation, atomic join, protected reads and solo compatibility", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  const ids: string[] = [];
  t.after(async () => {
    await Promise.all(ids.map((id) => prisma.game.delete({ where: { id } })));
    await app.close();
    await prisma.$disconnect();
  });

  const create = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy", mode: "duo" } });
  assert.equal(create.statusCode, HttpStatus.CREATED);
  const creator = duoCreateResponseSchema.parse(create.json());
  ids.push(creator.snapshot.id);
  assert.equal(creator.snapshot.players.length, 1);
  assert.equal(creator.snapshot.revision, 0);
  assert.equal(Object.hasOwn(creator.snapshot, "solution"), false);
  const url = `/api/games/${creator.snapshot.id}`;

  const noCredential = await app.inject({ method: "GET", url });
  assert.equal(noCredential.statusCode, HttpStatus.UNAUTHORIZED);
  assert.equal(noCredential.json().error, "unauthorized_player");
  const creatorRead = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${creator.playerCredential}` } });
  const creatorSnapshot = roomSnapshotSchema.parse(creatorRead.json());
  assert.equal(creatorSnapshot.selfSeat, 1);
  assert.deepEqual(creatorSnapshot.moves, []);
  assert.equal(Object.hasOwn(creatorRead.json(), "playerCredential"), false);
  assert.equal(Object.hasOwn(creatorRead.json(), "inviteToken"), false);

  const invalidJoin = await app.inject({ method: "POST", url: `${url}/join`, payload: { inviteToken: "x".repeat(43) } });
  assert.equal(invalidJoin.statusCode, HttpStatus.FORBIDDEN);
  assert.equal(invalidJoin.json().error, "invalid_invite");

  const joins = await Promise.all([1, 2].map(() => app.inject({
    method: "POST", url: `${url}/join`, payload: { inviteToken: creator.inviteToken },
  })));
  assert.deepEqual(joins.map((response) => response.statusCode).sort(), [HttpStatus.CREATED, HttpStatus.CONFLICT]);
  const friend = joinGameResponseSchema.parse(joins.find((response) => response.statusCode === HttpStatus.CREATED)?.json());
  assert.ok("playerCredential" in friend);
  const friendRead = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${friend.playerCredential}` } });
  assert.equal(roomSnapshotSchema.parse(friendRead.json()).selfSeat, 2);
  assert.equal(friendRead.json().players.length, 2);

  const repeatedJoin = await app.inject({
    method: "POST", url: `${url}/join`, payload: { inviteToken: creator.inviteToken },
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(repeatedJoin.statusCode, HttpStatus.OK);
  assert.equal(Object.hasOwn(repeatedJoin.json(), "playerCredential"), false);
  const thirdJoin = await app.inject({ method: "POST", url: `${url}/join`, payload: { inviteToken: creator.inviteToken } });
  assert.equal(thirdJoin.statusCode, HttpStatus.CONFLICT);
  assert.equal(thirdJoin.json().error, "room_full");

  const forgedSave = await app.inject({ method: "PATCH", url, payload: { board: creator.snapshot.board } });
  assert.equal(forgedSave.statusCode, HttpStatus.UNAUTHORIZED);
  const fullBoardSave = await app.inject({
    method: "PATCH", url, payload: { board: creator.snapshot.board },
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(fullBoardSave.statusCode, HttpStatus.FORBIDDEN);
  assert.equal(fullBoardSave.json().error, "full_board_write_forbidden");

  const cells = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value === 0 ? [{ row: rowIndex, col: colIndex }] : [],
  ));
  const first = cells[0];
  const second = cells[1];
  assert.ok(first && second);
  const firstCommand = { ...first, value: 1, expectedValue: 0, mutationId: randomUUID() };
  const noCredentialMove = await app.inject({ method: "PATCH", url: `${url}/cells`, payload: firstCommand });
  assert.equal(noCredentialMove.statusCode, HttpStatus.UNAUTHORIZED);
  const given = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value !== 0 ? [{ row: rowIndex, col: colIndex, value }] : [],
  ))[0];
  assert.ok(given);
  const immutable = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: { row: given.row, col: given.col,
      value: given.value === 1 ? 2 : 1, expectedValue: given.value, mutationId: randomUUID() },
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(immutable.statusCode, HttpStatus.UNPROCESSABLE_ENTITY);
  assert.equal(immutable.json().error, "immutable_given");

  const move = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: firstCommand,
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(move.statusCode, HttpStatus.OK);
  assert.equal(cellMoveAckSchema.parse(move.json()).revision, 1);
  const retry = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: firstCommand,
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.deepEqual(retry.json(), move.json());
  const protectedHistory = await app.inject({ url, headers: { authorization: `Bearer ${friend.playerCredential}` } });
  assert.deepEqual(roomSnapshotSchema.parse(protectedHistory.json()).moves, [
    { ...first, gameId: creator.snapshot.id, revision: 1, actorSeat: 1, value: 1 },
  ]);
  assert.equal((await app.inject({ url })).statusCode, HttpStatus.UNAUTHORIZED);
  const stale = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: { ...first, value: 2, expectedValue: 0, mutationId: randomUUID() },
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(stale.statusCode, HttpStatus.CONFLICT);
  assert.equal(stale.json().error, "stale_cell");
  assert.equal(stale.json().snapshot.board[first.row][first.col], 1);
  const otherCell = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: { ...second, value: 2, expectedValue: 0, mutationId: randomUUID() },
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(cellMoveAckSchema.parse(otherCell.json()).revision, 2);
  const reusedMutationId = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: { ...firstCommand, value: 3 },
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(reusedMutationId.statusCode, HttpStatus.CONFLICT);
  assert.equal(reusedMutationId.json().error, "mutation_id_reused");
  const afterMoves = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${friend.playerCredential}` } });
  assert.equal(afterMoves.json().board[first.row][first.col], 1);
  assert.equal(afterMoves.json().board[second.row][second.col], 2);
  assert.equal(afterMoves.json().revision, 2);

  const noCheckCredential = await app.inject({ method: "POST", url: `${url}/check`, payload: {} });
  assert.equal(noCheckCredential.statusCode, HttpStatus.UNAUTHORIZED);
  const check = await app.inject({
    method: "POST", url: `${url}/check`, payload: {},
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(check.statusCode, HttpStatus.OK);

  const noTicketCredential = await app.inject({ method: "POST", url: `${url}/socket-ticket` });
  assert.equal(noTicketCredential.statusCode, HttpStatus.UNAUTHORIZED);
  const ticketResponse = await app.inject({
    method: "POST", url: `${url}/socket-ticket`, headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(ticketResponse.statusCode, HttpStatus.CREATED);
  const ticket = socketTicketResponseSchema.parse(ticketResponse.json());
  assert.deepEqual(consumeSocketTicket(creator.snapshot.id, ticket.ticket), { seat: 2, roomId: creator.snapshot.id });
  assert.equal(consumeSocketTicket(creator.snapshot.id, ticket.ticket), null);

  const soloCreate = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy" } });
  const solo = soloSnapshotSchema.parse(soloCreate.json());
  ids.push(solo.id);
  const soloRead = await app.inject({ method: "GET", url: `/api/games/${solo.id}` });
  assert.equal(soloSnapshotSchema.parse(soloRead.json()).mode, "solo");
});

test("a prepared room credential can confirm again after a lost response", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  let id: string | undefined;
  t.after(async () => {
    if (id) await prisma.game.delete({ where: { id } });
    await app.close();
    await prisma.$disconnect();
  });
  const created = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy", mode: "duo" } });
  const { snapshot, inviteToken, playerCredential: creator } = duoCreateResponseSchema.parse(created.json());
  id = snapshot.id;
  const url = `/api/games/${id}`;
  const read = (credential: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${credential}` } });
  const prepare = (token: string) => app.inject({
    method: "POST", url: `${url}/join`, payload: { inviteToken: token, intent: "prepare" },
  });
  const confirm = (credential?: string) => app.inject({
    method: "POST", url: `${url}/join`, payload: { inviteToken, intent: "confirm" },
    headers: credential ? { authorization: `Bearer ${credential}` } : undefined,
  });

  assert.equal((await prepare("x".repeat(43))).statusCode, HttpStatus.FORBIDDEN);
  assert.equal((await confirm()).statusCode, HttpStatus.UNAUTHORIZED);
  const prepared = await prepare(inviteToken);
  assert.equal(prepared.statusCode, HttpStatus.OK);
  assert.equal(prepared.headers["cache-control"], "no-store");
  const { playerCredential } = joinCredentialResponseSchema.parse(prepared.json());
  const other = joinCredentialResponseSchema.parse((await prepare(inviteToken)).json()).playerCredential;
  assert.equal((await read(playerCredential)).statusCode, HttpStatus.UNAUTHORIZED);
  assert.equal(roomSnapshotSchema.parse((await read(creator)).json()).players.length, 1);

  const simultaneous = await Promise.all([confirm(playerCredential), confirm(playerCredential)]);
  assert.deepEqual(simultaneous.map((response) => response.statusCode).sort(), [HttpStatus.OK, HttpStatus.CREATED]);
  // The client may have received neither confirmation response.
  const retry = await confirm(playerCredential);
  assert.equal(retry.statusCode, HttpStatus.OK);
  const retried = joinGameResponseSchema.parse(retry.json());
  assert.ok("snapshot" in retried);
  assert.equal(retried.snapshot.selfSeat, 2);
  assert.equal(Object.hasOwn(retry.json(), "playerCredential"), false);
  assert.equal(roomSnapshotSchema.parse((await read(playerCredential)).json()).players.length, 2);
  assert.equal((await confirm(other)).statusCode, HttpStatus.CONFLICT);
});

test("concurrent room moves merge across cells and conflict on the same cell", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  const created = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy", mode: "duo" } });
  assert.equal(created.statusCode, HttpStatus.CREATED);
  const creator = duoCreateResponseSchema.parse(created.json());
  const id = creator.snapshot.id;
  t.after(async () => {
    await prisma.game.delete({ where: { id } });
    await app.close();
    await prisma.$disconnect();
  });
  const joined = await app.inject({ method: "POST", url: `/api/games/${id}/join`, payload: { inviteToken: creator.inviteToken } });
  const friend = joinGameResponseSchema.parse(joined.json());
  assert.ok("playerCredential" in friend);
  const cells = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value === 0 ? [{ row: rowIndex, col: colIndex }] : [],
  ));
  const [first, second, third] = cells;
  assert.ok(first && second && third);
  const url = `/api/games/${id}/cells`;
  const submit = (credential: string, position: { row: number; col: number }, value: number, mutationId = randomUUID()) =>
    app.inject({ method: "PATCH", url, payload: { ...position, value, expectedValue: 0, mutationId },
      headers: { authorization: `Bearer ${credential}` } });

  const independent = await Promise.all([
    submit(creator.playerCredential, first, 1),
    submit(friend.playerCredential, second, 2),
  ]);
  assert.deepEqual(independent.map((response) => response.statusCode), [HttpStatus.OK, HttpStatus.OK]);
  assert.deepEqual(independent.map((response) => response.json().revision).sort(), [1, 2]);
  const collision = await Promise.all([
    submit(creator.playerCredential, third, 3),
    submit(friend.playerCredential, third, 4),
  ]);
  assert.deepEqual(collision.map((response) => response.statusCode).sort(), [HttpStatus.OK, HttpStatus.CONFLICT]);
  const winner = collision.find((response) => response.statusCode === HttpStatus.OK);
  const loser = collision.find((response) => response.statusCode === HttpStatus.CONFLICT);
  assert.ok(winner && loser);
  assert.equal(loser.json().error, "stale_cell");
  assert.equal(loser.json().snapshot.board[third.row][third.col], winner.json().value);
  const latest = await app.inject({ method: "GET", url: `/api/games/${id}`,
    headers: { authorization: `Bearer ${creator.playerCredential}` } });
  assert.equal(latest.json().revision, 3);
  assert.equal(latest.json().board[first.row][first.col], 1);
  assert.equal(latest.json().board[second.row][second.col], 2);
  assert.equal(latest.json().board[third.row][third.col], winner.json().value);
});

test("a final cell move persists completion for both seats and remains idempotent", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  const created = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy", mode: "duo" } });
  const creator = duoCreateResponseSchema.parse(created.json());
  const id = creator.snapshot.id;
  t.after(async () => {
    await prisma.game.delete({ where: { id } });
    await app.close();
    await prisma.$disconnect();
  });
  const stored = await prisma.game.findUniqueOrThrow({ where: { id } });
  const solution = boardSchema.parse(stored.solution);
  const last = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value === 0 ? [{ row: rowIndex, col: colIndex }] : [],
  ))[0];
  assert.ok(last);
  const board = cloneBoard(solution);
  board[last.row][last.col] = 0;
  await prisma.game.update({ where: { id }, data: { board } });
  const command = { ...last, expectedValue: 0, value: solution[last.row][last.col], mutationId: randomUUID() };
  const headers = { authorization: `Bearer ${creator.playerCredential}` };
  const finalMove = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`, payload: command, headers });
  assert.equal(finalMove.statusCode, HttpStatus.OK);
  const { isComplete, completedAt } = cellMoveAckSchema.parse(finalMove.json());
  assert.equal(isComplete, true);
  assert.ok(completedAt);
  const joined = await app.inject({ method: "POST", url: `/api/games/${id}/join`, payload: { inviteToken: creator.inviteToken } });
  const friend = joinGameResponseSchema.parse(joined.json());
  assert.ok("playerCredential" in friend);
  assert.equal(friend.snapshot.updatedAt, completedAt);
  // Later room metadata must not change the finish time.
  await prisma.game.update({ where: { id }, data: { updatedAt: new Date(Date.parse(completedAt) + 60_000) } });
  const retry = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`, payload: command, headers });
  assert.deepEqual(retry.json(), finalMove.json());
  for (const credential of [creator.playerCredential, friend.playerCredential]) {
    const loaded = await app.inject({ method: "GET", url: `/api/games/${id}`,
      headers: { authorization: `Bearer ${credential}` } });
    const snapshot = roomSnapshotSchema.parse(loaded.json());
    assert.equal(snapshot.isComplete, true);
    assert.equal(snapshot.revision, 1);
    assert.equal(snapshot.updatedAt, completedAt);
    assert.deepEqual(snapshot.board, solution);
  }
});

test("duo settings persist and shared lives survive reload and move retries", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  const settings = { difficulty: "easy", playMode: "lives", feedbackMode: "always", hints: false };
  const created = await app.inject({ method: "POST", url: "/api/games", payload: { mode: "duo", settings } });
  assert.equal(created.statusCode, HttpStatus.CREATED);
  const creator = duoCreateResponseSchema.parse(created.json());
  const id = creator.snapshot.id;
  t.after(async () => { await prisma.game.delete({ where: { id } }); await app.close(); await prisma.$disconnect(); });
  assert.deepEqual(creator.snapshot.settings, settings);
  const stored = await prisma.game.findUniqueOrThrow({ where: { id } });
  const solution = boardSchema.parse(stored.solution);
  const empty = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value === 0 ? [{ row: rowIndex, col: colIndex }] : [],
  ));
  const headers = { authorization: `Bearer ${creator.playerCredential}` };
  for (const [index, cell] of empty.slice(0, 3).entries()) {
    const correct = solution[cell.row][cell.col];
    const command = { ...cell, value: correct === 1 ? 2 : 1, expectedValue: 0, mutationId: randomUUID() };
    const move = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`, headers, payload: command });
    assert.equal(move.statusCode, HttpStatus.OK);
    assert.equal(cellMoveAckSchema.parse(move.json()).remainingLives, 2 - index);
    assert.equal(move.json().revision, index + 1);
    if (index === 0) {
      const unchanged = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`, headers,
        payload: { ...command, expectedValue: command.value, mutationId: randomUUID() } });
      assert.equal(unchanged.statusCode, HttpStatus.UNPROCESSABLE_ENTITY);
      assert.equal(unchanged.json().error, "unchanged_cell");
    }
    const retry = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`, headers, payload: command });
    assert.deepEqual(retry.json(), move.json());
  }
  const loaded = await app.inject({ method: "GET", url: `/api/games/${id}`, headers });
  assert.equal(roomSnapshotSchema.parse(loaded.json()).remainingLives, 0);
  const blocked = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`, headers,
    payload: { ...empty[3], value: 1, expectedValue: 0, mutationId: randomUUID() } });
  assert.equal(blocked.statusCode, HttpStatus.CONFLICT);
});

test("timed duo rejects a move after the shared deadline", { skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration" }, async (t) => {
  const app = await buildApp();
  const created = await app.inject({ method: "POST", url: "/api/games", payload: {
    mode: "duo", settings: { difficulty: "easy", playMode: "timed", feedbackMode: "off", hints: false },
  } });
  const creator = duoCreateResponseSchema.parse(created.json());
  const id = creator.snapshot.id;
  t.after(async () => { await prisma.game.delete({ where: { id } }); await app.close(); await prisma.$disconnect(); });
  await prisma.game.update({ where: { id }, data: { createdAt: new Date(Date.now() - (timeLimitSeconds("easy") + 1) * 1000) } });
  const cell = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value === 0 ? [{ row: rowIndex, col: colIndex }] : [],
  ))[0];
  const move = await app.inject({ method: "PATCH", url: `/api/games/${id}/cells`,
    headers: { authorization: `Bearer ${creator.playerCredential}` },
    payload: { ...cell, value: 1, expectedValue: 0, mutationId: randomUUID() } });
  assert.equal(move.statusCode, HttpStatus.CONFLICT);
  assert.equal(move.json().error, "game_complete");
});
