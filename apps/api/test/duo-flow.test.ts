import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { cellMoveAckSchema, duoCreateResponseSchema, joinGameResponseSchema, roomSnapshotSchema, socketTicketResponseSchema, soloSnapshotSchema } from "@sudoku/shared";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL;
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
  assert.equal(create.statusCode, 201);
  const creator = duoCreateResponseSchema.parse(create.json());
  ids.push(creator.snapshot.id);
  assert.equal(creator.snapshot.players.length, 1);
  assert.equal(creator.snapshot.revision, 0);
  assert.equal(Object.hasOwn(creator.snapshot, "solution"), false);
  const url = `/api/games/${creator.snapshot.id}`;

  const noCredential = await app.inject({ method: "GET", url });
  assert.equal(noCredential.statusCode, 401);
  assert.equal(noCredential.json().error, "unauthorized_player");
  const creatorRead = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${creator.playerCredential}` } });
  assert.equal(roomSnapshotSchema.parse(creatorRead.json()).selfSeat, 1);
  assert.equal(Object.hasOwn(creatorRead.json(), "playerCredential"), false);
  assert.equal(Object.hasOwn(creatorRead.json(), "inviteToken"), false);

  const invalidJoin = await app.inject({ method: "POST", url: `${url}/join`, payload: { inviteToken: "x".repeat(43) } });
  assert.equal(invalidJoin.statusCode, 403);
  assert.equal(invalidJoin.json().error, "invalid_invite");

  const joins = await Promise.all([1, 2].map(() => app.inject({
    method: "POST", url: `${url}/join`, payload: { inviteToken: creator.inviteToken },
  })));
  assert.deepEqual(joins.map((response) => response.statusCode).sort(), [201, 409]);
  const friend = joinGameResponseSchema.parse(joins.find((response) => response.statusCode === 201)?.json());
  assert.ok("playerCredential" in friend);
  const friendRead = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${friend.playerCredential}` } });
  assert.equal(roomSnapshotSchema.parse(friendRead.json()).selfSeat, 2);
  assert.equal(friendRead.json().players.length, 2);

  const repeatedJoin = await app.inject({
    method: "POST", url: `${url}/join`, payload: { inviteToken: creator.inviteToken },
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(repeatedJoin.statusCode, 200);
  assert.equal(Object.hasOwn(repeatedJoin.json(), "playerCredential"), false);
  const thirdJoin = await app.inject({ method: "POST", url: `${url}/join`, payload: { inviteToken: creator.inviteToken } });
  assert.equal(thirdJoin.statusCode, 409);
  assert.equal(thirdJoin.json().error, "room_full");

  const forgedSave = await app.inject({ method: "PATCH", url, payload: { board: creator.snapshot.board } });
  assert.equal(forgedSave.statusCode, 401);
  const fullBoardSave = await app.inject({
    method: "PATCH", url, payload: { board: creator.snapshot.board },
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(fullBoardSave.statusCode, 403);
  assert.equal(fullBoardSave.json().error, "full_board_write_forbidden");

  const cells = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value === 0 ? [{ row: rowIndex, col: colIndex }] : [],
  ));
  const first = cells[0];
  const second = cells[1];
  assert.ok(first && second);
  const firstCommand = { ...first, value: 1, expectedValue: 0, mutationId: randomUUID() };
  const noCredentialMove = await app.inject({ method: "PATCH", url: `${url}/cells`, payload: firstCommand });
  assert.equal(noCredentialMove.statusCode, 401);
  const given = creator.snapshot.puzzle.flatMap((row, rowIndex) => row.flatMap((value, colIndex) =>
    value !== 0 ? [{ row: rowIndex, col: colIndex, value }] : [],
  ))[0];
  assert.ok(given);
  const immutable = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: { row: given.row, col: given.col,
      value: given.value === 1 ? 2 : 1, expectedValue: given.value, mutationId: randomUUID() },
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(immutable.statusCode, 422);
  assert.equal(immutable.json().error, "immutable_given");

  const move = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: firstCommand,
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.equal(move.statusCode, 200);
  assert.equal(cellMoveAckSchema.parse(move.json()).revision, 1);
  const retry = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: firstCommand,
    headers: { authorization: `Bearer ${creator.playerCredential}` },
  });
  assert.deepEqual(retry.json(), move.json());
  const stale = await app.inject({
    method: "PATCH", url: `${url}/cells`, payload: { ...first, value: 2, expectedValue: 0, mutationId: randomUUID() },
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(stale.statusCode, 409);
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
  assert.equal(reusedMutationId.statusCode, 409);
  assert.equal(reusedMutationId.json().error, "mutation_id_reused");
  const afterMoves = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${friend.playerCredential}` } });
  assert.equal(afterMoves.json().board[first.row][first.col], 1);
  assert.equal(afterMoves.json().board[second.row][second.col], 2);
  assert.equal(afterMoves.json().revision, 2);

  const noCheckCredential = await app.inject({ method: "POST", url: `${url}/check`, payload: {} });
  assert.equal(noCheckCredential.statusCode, 401);
  const check = await app.inject({
    method: "POST", url: `${url}/check`, payload: {},
    headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(check.statusCode, 200);

  const noTicketCredential = await app.inject({ method: "POST", url: `${url}/socket-ticket` });
  assert.equal(noTicketCredential.statusCode, 401);
  const ticketResponse = await app.inject({
    method: "POST", url: `${url}/socket-ticket`, headers: { authorization: `Bearer ${friend.playerCredential}` },
  });
  assert.equal(ticketResponse.statusCode, 201);
  const ticket = socketTicketResponseSchema.parse(ticketResponse.json());
  assert.equal(consumeSocketTicket(creator.snapshot.id, ticket.ticket), 2);
  assert.equal(consumeSocketTicket(creator.snapshot.id, ticket.ticket), null);

  const soloCreate = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy" } });
  const solo = soloSnapshotSchema.parse(soloCreate.json());
  ids.push(solo.id);
  const soloRead = await app.inject({ method: "GET", url: `/api/games/${solo.id}` });
  assert.equal(soloSnapshotSchema.parse(soloRead.json()).mode, "solo");
});
