import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { duoCreateResponseSchema, joinGameResponseSchema, soloCreateResponseSchema, soloSnapshotSchema } from "@sudoku/shared";
import { HttpStatus } from "../src/lib/http-status";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");
const { prisma } = await import("../src/lib/prisma");

test("linking a game requires an account and its own player key and keeps guest links working", {
  skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration",
}, async (t) => {
  const app = await buildApp();
  const accounts: string[] = [];
  const games: string[] = [];
  t.after(async () => {
    await prisma.game.deleteMany({ where: { id: { in: games } } });
    await prisma.account.deleteMany({ where: { id: { in: accounts } } });
    await app.close();
    await prisma.$disconnect();
  });

  async function accountToken() {
    const token = randomBytes(32).toString("base64url");
    const account = await prisma.account.create({
      data: { email: `${randomUUID()}@example.test`, sessions: { create: {
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      } } },
    });
    accounts.push(account.id);
    return { token, id: account.id };
  }
  const [first, second] = await Promise.all([accountToken(), accountToken()]);
  const post = (url: string, payload: object, bearer?: string) => app.inject({
    method: "POST", url, payload, headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  });
  const link = (id: string, playerCredential: string, token?: string) => post(`/api/account/games/${id}`, { playerCredential }, token);
  const read = (id: string, credential?: string) => app.inject({
    method: "GET", url: `/api/games/${id}`, headers: credential ? { authorization: `Bearer ${credential}` } : {},
  });

  const oldSolo = soloSnapshotSchema.parse((await post("/api/games", { difficulty: "easy" })).json());
  games.push(oldSolo.id);
  const soloResponse = await post("/api/games", { mode: "solo", settings: { difficulty: "easy" }, withCredential: true });
  assert.equal(soloResponse.statusCode, HttpStatus.CREATED);
  assert.equal(soloResponse.headers["cache-control"], "no-store");
  const solo = soloCreateResponseSchema.parse(soloResponse.json());
  games.push(solo.snapshot.id);
  assert.equal((await link(solo.snapshot.id, solo.playerCredential)).statusCode, HttpStatus.UNAUTHORIZED);
  assert.equal((await link(oldSolo.id, solo.playerCredential, first.token)).statusCode, HttpStatus.FORBIDDEN);
  assert.equal((await link(solo.snapshot.id, "invalid", first.token)).statusCode, HttpStatus.BAD_REQUEST);
  assert.equal((await link(solo.snapshot.id, solo.playerCredential, first.token)).statusCode, HttpStatus.NO_CONTENT);
  assert.equal((await link(solo.snapshot.id, solo.playerCredential, second.token)).statusCode, HttpStatus.CONFLICT);
  assert.deepEqual((await read(solo.snapshot.id)).json(), solo.snapshot);
  assert.deepEqual((await read(oldSolo.id)).json(), oldSolo);

  const room = duoCreateResponseSchema.parse((await post("/api/games", { mode: "duo", difficulty: "easy" })).json());
  const id = room.snapshot.id;
  games.push(id);
  assert.equal((await link(id, room.inviteToken, first.token)).statusCode, HttpStatus.FORBIDDEN);
  assert.equal((await link(id, solo.playerCredential, first.token)).statusCode, HttpStatus.FORBIDDEN);
  const guest = joinGameResponseSchema.parse((await post(`/api/games/${id}/join`, { inviteToken: room.inviteToken })).json());
  assert.ok("playerCredential" in guest);
  const results = await Promise.all([first, second].map(({ token }) => link(id, room.playerCredential, token)));
  assert.deepEqual(results.map(({ statusCode }) => statusCode).sort(), [HttpStatus.NO_CONTENT, HttpStatus.CONFLICT]);
  const [winner, other] = results[0].statusCode === HttpStatus.NO_CONTENT ? [first, second] : [second, first];
  assert.equal((await link(id, room.playerCredential, winner.token)).statusCode, HttpStatus.NO_CONTENT);
  assert.equal((await link(id, guest.playerCredential, winner.token)).statusCode, HttpStatus.CONFLICT);
  assert.equal((await link(id, guest.playerCredential, other.token)).statusCode, HttpStatus.NO_CONTENT);
  const players = await prisma.gamePlayer.findMany({ where: { roomId: id }, orderBy: { seat: "asc" } });
  assert.deepEqual(players.map(({ accountId }) => accountId), [winner.id, other.id]);
  assert.equal((await read(id, guest.playerCredential)).json().selfSeat, 2);
  assert.equal((await read(id, winner.token)).json().selfSeat, 1);

  const soloInput = { mode: "solo", settings: { difficulty: "easy" }, withCredential: true };
  const signedSolo = soloCreateResponseSchema.parse((await post("/api/games", soloInput, first.token)).json());
  games.push(signedSolo.snapshot.id);
  const signedRoom = duoCreateResponseSchema.parse((await post("/api/games", { mode: "duo", difficulty: "easy" }, second.token)).json());
  games.push(signedRoom.snapshot.id);
  for (const [created, owner, other] of [[signedSolo, first, second], [signedRoom, second, first]] as const) {
    const createdId = created.snapshot.id;
    const seat = await prisma.gamePlayer.findFirst({ where: { seat: 1, OR: [{ gameId: createdId }, { roomId: createdId }] } });
    assert.equal(seat?.accountId, owner.id);
    assert.equal((await link(createdId, created.playerCredential, other.token)).statusCode, HttpStatus.CONFLICT);
  }
  const legacySigned = soloSnapshotSchema.parse((await post("/api/games", { difficulty: "easy" }, first.token)).json());
  games.push(legacySigned.id);
  const legacySeat = await prisma.gamePlayer.findUnique({ where: { gameId_seat: { gameId: legacySigned.id, seat: 1 } } });
  assert.equal(legacySeat?.accountId, first.id);

  const guestSolo = soloCreateResponseSchema.parse((await post("/api/games", soloInput)).json());
  games.push(guestSolo.snapshot.id);
  const guestSeat = await prisma.gamePlayer.findUnique({ where: { gameId_seat: { gameId: guestSolo.snapshot.id, seat: 1 } } });
  assert.equal(guestSeat?.accountId, null);
  assert.equal((await post("/api/games", soloInput, "malformed")).statusCode, HttpStatus.UNAUTHORIZED);
  const expiredToken = await accountToken();
  await prisma.accountSession.updateMany({ where: { accountId: expiredToken.id }, data: { expiresAt: new Date(0) } });
  const denied = await post("/api/games", soloInput, expiredToken.token);
  assert.equal(denied.statusCode, HttpStatus.UNAUTHORIZED);
  assert.equal(denied.json().error, "account_session_required");
});
