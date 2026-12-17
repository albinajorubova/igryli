import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { accountGamesSchema, gameSettingsSchema, roomLobbyCreateResponseSchema, roomLobbySchema, roomSnapshotSchema } from "@sudoku/shared";
import { HttpStatus } from "../src/lib/http-status";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");
const { prisma } = await import("../src/lib/prisma");
const { consumeSocketTicket } = await import("../src/modules/game/socket-ticket");

test("a lobby keeps both accounts and starts one game only after they confirm the current settings", {
  skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration",
}, async (t) => {
  const app = await buildApp();
  const accounts: string[] = [];
  let roomId: string | undefined;
  t.after(async () => {
    if (roomId) {
      await prisma.game.deleteMany({ where: { roomId } });
      await prisma.room.deleteMany({ where: { id: roomId } });
    }
    await prisma.account.deleteMany({ where: { id: { in: accounts } } });
    await app.close();
    await prisma.$disconnect();
  });
  async function createAccount() {
    const token = randomBytes(32).toString("base64url");
    const account = await prisma.account.create({ data: {
      email: `${randomUUID()}@example.test`,
      sessions: { create: { tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60_000) } },
    } });
    accounts.push(account.id);
    return token;
  }
  const [host, guest, outsider] = await Promise.all([createAccount(), createAccount(), createAccount()]);
  const headers = (token?: string) => token ? { authorization: `Bearer ${token}` } : {};
  const post = (url: string, payload: object, token?: string) => app.inject({ method: "POST", url, payload, headers: headers(token) });
  const get = (url: string, token?: string) => app.inject({ url, headers: headers(token) });
  const response = await post("/api/rooms", {}, host);
  assert.equal(response.statusCode, HttpStatus.CREATED);
  const created = roomLobbyCreateResponseSchema.parse(response.json());
  roomId = created.lobby.id;
  const room = `/api/rooms/${roomId}`;
  const gameUrl = `/api/games/${roomId}`;
  assert.equal(created.lobby.gameId, null);
  assert.equal(await prisma.game.count({ where: { roomId } }), 0);
  assert.equal((await get(room, outsider)).statusCode, HttpStatus.UNAUTHORIZED);

  const guestKey = (await post(`${gameUrl}/join`, { intent: "prepare", inviteToken: created.inviteToken })).json().playerCredential;
  const join = (accountToken: string) => post(`${gameUrl}/join`,
    { intent: "confirm", inviteToken: created.inviteToken, accountToken }, guestKey);
  assert.equal((await join(host)).json().error, "game_already_linked");
  assert.equal((await join(guest)).statusCode, HttpStatus.CREATED);
  const waiting = roomLobbySchema.parse((await get(gameUrl, guest)).json());
  assert.equal(waiting.selfSeat, 2);
  assert.equal(waiting.players.length, 2);
  assert.equal(waiting.gameId, null);

  const act = (token: string, payload: object) => post(`${room}/actions`, payload, token);
  const ready = (token: string, revision: number) => act(token, { type: "ready", revision, ready: true });
  const start = (token: string, revision: number) => act(token, { type: "start", revision });
  assert.equal((await start(host, 0)).json().error, "room_not_ready");
  assert.equal((await ready(guest, 0)).statusCode, HttpStatus.OK);
  const settings = gameSettingsSchema.parse({ difficulty: "medium", playMode: "timed" });
  assert.equal((await act(guest, { type: "settings", revision: 0, settings })).statusCode, HttpStatus.FORBIDDEN);
  const revised = roomLobbySchema.parse((await act(host, { type: "settings", revision: 0, settings })).json());
  assert.equal(revised.settingsRevision, 1);
  assert.deepEqual(revised.readySeats, []);
  assert.equal((await ready(guest, 0)).json().error, "stale_room_settings");
  assert.equal((await ready(guest, 1)).statusCode, HttpStatus.OK);
  assert.equal((await ready(host, 1)).statusCode, HttpStatus.OK);
  assert.equal((await start(guest, 1)).statusCode, HttpStatus.FORBIDDEN);
  const startTime = Date.now();
  const starts = await Promise.all([start(host, 1), start(host, 1)]);
  assert.deepEqual(starts.map((entry) => entry.statusCode), [HttpStatus.OK, HttpStatus.OK]);
  const [first, second] = starts.map((entry) => roomLobbySchema.parse(entry.json()));
  assert.ok(first.gameId);
  assert.equal(first.gameId, second.gameId);
  assert.equal(await prisma.game.count({ where: { roomId } }), 1);
  const snapshot = roomSnapshotSchema.parse((await get(gameUrl, guest)).json());
  assert.equal(snapshot.id, first.gameId);
  const ticket = await post(`/api/games/${snapshot.id}/socket-ticket`, {}, guest);
  assert.deepEqual(consumeSocketTicket(snapshot.id, ticket.json().ticket), { roomId, seat: 2 });
  assert.ok(Date.parse(snapshot.createdAt) >= startTime);
  assert.deepEqual(snapshot.settings, settings);
  assert.deepEqual(snapshot.puzzle, snapshot.board);
  assert.equal((await get(gameUrl, outsider)).statusCode, HttpStatus.UNAUTHORIZED);
  assert.equal((await get("/api/account/games")).statusCode, HttpStatus.UNAUTHORIZED);
  const lists = await Promise.all([host, guest, outsider].map(async (token) => accountGamesSchema.parse((await get("/api/account/games", token)).json())));
  assert.deepEqual(lists.map((rows) => rows.map(({ id }) => id)), [[snapshot.id], [snapshot.id], []]);
});
