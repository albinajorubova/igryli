import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createConnection, type Socket } from "node:net";
import test from "node:test";
import Fastify from "fastify";
import { cloneBoard, socketEventSchema, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { attachRoomLive, publishRoomMove, refreshRoomConnections } from "../src/modules/game/room-live";
import { issueSocketTicket } from "../src/modules/game/socket-ticket";
import { HttpStatus } from "../src/lib/http-status";

const origin = "http://localhost:5173";
const room: RoomSnapshot = {
  id: "room-transport", puzzle: PUZZLE, board: PUZZLE, difficulty: "easy", isComplete: false,
  createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z",
  mode: "duo", revision: 0, selfSeat: 1,
  settings: { difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false }, remainingLives: 3,
  players: [{ seat: 1, joinedAt: "2026-11-19T00:00:00.000Z" }, { seat: 2, joinedAt: "2026-11-19T00:00:00.000Z" }],
};

class TestSocket {
  private input = Buffer.alloc(0);
  private status: number | null = null;
  private events: SocketEvent[] = [];
  private waiters: ((event: SocketEvent) => void)[] = [];
  private headerWaiter: ((status: number) => void) | null = null;

  constructor(readonly socket: Socket) {
    socket.on("data", (chunk: Buffer) => this.receive(chunk));
  }

  header(): Promise<number> {
    if (this.status !== null) return Promise.resolve(this.status);
    return new Promise((resolve) => { this.headerWaiter = resolve; });
  }

  next(label = "event"): Promise<SocketEvent> {
    const queued = this.events.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), 2000);
      this.waiters.push((event) => { clearTimeout(timer); resolve(event); });
    });
  }

  private receive(chunk: Buffer): void {
    this.input = Buffer.concat([this.input, chunk]);
    if (this.status === null) {
      const end = this.input.indexOf("\r\n\r\n");
      if (end < 0) return;
      this.status = Number(/^HTTP\/1\.1 (\d+)/.exec(this.input.subarray(0, end).toString())?.[1]);
      this.input = this.input.subarray(end + 4);
      this.headerWaiter?.(this.status);
    }
    while (this.input.length >= 2) {
      const code = this.input[1] & 0x7f;
      const offset = code === 126 ? 4 : 2;
      if (this.input.length < offset) return;
      const length = code === 126 ? this.input.readUInt16BE(2) : code;
      if (this.input.length < offset + length) return;
      const opcode = this.input[0] & 0x0f;
      const payload = this.input.subarray(offset, offset + length);
      this.input = this.input.subarray(offset + length);
      if (opcode !== 1) continue;
      const event = socketEventSchema.parse(JSON.parse(payload.toString()));
      const waiter = this.waiters.shift();
      if (waiter) waiter(event);
      else this.events.push(event);
    }
  }
}

async function connect(port: number, ticket: string, requestOrigin: string | null = origin, pathId = room.id): Promise<TestSocket> {
  const socket = createConnection({ host: "127.0.0.1", port });
  const client = new TestSocket(socket);
  socket.write([
    `GET /api/games/${pathId}/live HTTP/1.1`,
    `Host: 127.0.0.1:${port}`,
    "Upgrade: websocket",
    "Connection: Upgrade",
    ...(requestOrigin ? [`Origin: ${requestOrigin}`] : []),
    "Sec-WebSocket-Version: 13",
    `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}`,
    `Sec-WebSocket-Protocol: sudoku.v1, ticket.${ticket}`,
    "", "",
  ].join("\r\n"));
  return client;
}

test("room and game URLs share moves, completion and presence with path-bound one-use tickets", async (t) => {
  const app = Fastify({ logger: false });
  const game = { ...room, roomId: room.id, id: "lobby-game" };
  attachRoomLive(app, origin, async (_id, seat) => ({ ...game, selfSeat: seat }));
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const port = Number(new URL(address).port);
  const clients: TestSocket[] = [];
  t.after(async () => {
    for (const client of clients) client.socket.destroy();
    await app.close();
  });

  const firstTicket = issueSocketTicket(room.id, 1).ticket;
  const first = await connect(port, firstTicket);
  clients.push(first);
  assert.equal(await first.header(), HttpStatus.SWITCHING_PROTOCOLS);
  const initial = await first.next("first snapshot");
  assert.equal(initial.type, "room.snapshot");
  if (initial.type === "room.snapshot") assert.deepEqual(initial.connectedSeats, [1]);
  assert.deepEqual(await first.next("first presence"), { type: "player.presence", seat: 1, connected: true });

  const replay = await connect(port, firstTicket);
  clients.push(replay);
  assert.equal(await replay.header(), HttpStatus.UNAUTHORIZED);

  const wrongPath = await connect(port, issueSocketTicket(game.id, 2, room.id).ticket);
  clients.push(wrongPath);
  assert.equal(await wrongPath.header(), HttpStatus.UNAUTHORIZED);

  const second = await connect(port, issueSocketTicket(game.id, 2, room.id).ticket, origin, game.id);
  clients.push(second);
  assert.equal(await second.header(), HttpStatus.SWITCHING_PROTOCOLS);
  const secondInitial = await second.next("second snapshot");
  assert.equal(secondInitial.type, "room.snapshot");
  if (secondInitial.type === "room.snapshot") assert.deepEqual(secondInitial.connectedSeats, [1, 2]);
  assert.deepEqual(await first.next("friend joined"), { type: "player.presence", seat: 2, connected: true });
  assert.deepEqual(await second.next("friend presence"), { type: "player.presence", seat: 2, connected: true });

  const ack = { mutationId: randomUUID(), revision: 1, actorSeat: 1 as const, row: 0, col: 0, value: 5,
    isComplete: true, completedAt: "2026-11-19T00:05:00.000Z" };
  publishRoomMove(room.id, ack, game.id);
  for (const client of [first, second]) {
    assert.deepEqual(await client.next("cell changed"), { type: "cell.changed", ...ack });
    assert.deepEqual(await client.next("game completed"), {
      type: "game.completed", revision: 1, actorSeat: 1, completedAt: ack.completedAt,
    });
  }
  second.socket.write(Buffer.from([0x88, 0x80, 0, 0, 0, 0]));
  assert.deepEqual(await first.next("friend left"), { type: "player.presence", seat: 2, connected: false });
});

test("the same room reconnects to its new game and ignores moves from the previous game", async (t) => {
  const app = Fastify({ logger: false });
  let latest = room;
  attachRoomLive(app, origin, async (_id, seat) => ({ ...latest, selfSeat: seat }));
  const port = Number(new URL(await app.listen({ host: "127.0.0.1", port: 0 })).port);
  t.after(() => app.close());
  const first = await connect(port, issueSocketTicket(room.id, 1).ticket);
  t.after(() => first.socket.destroy());
  assert.equal((await first.next()).type, "room.snapshot");
  latest = { ...room, id: "new-game", roomId: room.id };
  const closed = once(first.socket, "close");
  refreshRoomConnections(room.id);
  await closed;

  const next = await connect(port, issueSocketTicket(room.id, 1).ticket);
  t.after(() => next.socket.destroy());
  const event = await next.next();
  assert.equal(event.type, "room.snapshot");
  if (event.type === "room.snapshot") assert.equal(event.snapshot.id, latest.id);
  assert.equal((await next.next()).type, "player.presence");
  const ack = { mutationId: randomUUID(), revision: 1, actorSeat: 2 as const, row: 0, col: 0, value: 5, isComplete: false };
  publishRoomMove(room.id, { ...ack, value: 7 }, room.id);
  publishRoomMove(room.id, ack, latest.id);
  assert.deepEqual(await next.next(), { type: "cell.changed", ...ack });
});

test("native API Origin or no Origin still needs a one-use ticket; foreign browser Origin is rejected", async (t) => {
  const app = Fastify({ logger: false });
  attachRoomLive(app, origin, async (_id, seat) => ({ ...room, selfSeat: seat }));
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const port = Number(new URL(address).port);
  const clients: TestSocket[] = [];
  t.after(async () => {
    for (const client of clients) client.socket.destroy();
    await app.close();
  });
  const ticket = issueSocketTicket(room.id, 1).ticket;
  const foreign = await connect(port, ticket, "https://foreign.example");
  clients.push(foreign);
  assert.equal(await foreign.header(), HttpStatus.UNAUTHORIZED);
  const native = await connect(port, ticket, "http://127.0.0.1:" + port);
  clients.push(native);
  assert.equal(await native.header(), HttpStatus.SWITCHING_PROTOCOLS);
  assert.equal((await native.next()).type, "room.snapshot");
  const replay = await connect(port, ticket, null);
  clients.push(replay);
  assert.equal(await replay.header(), HttpStatus.UNAUTHORIZED);
  const noOrigin = await connect(port, issueSocketTicket(room.id, 2).ticket, null);
  clients.push(noOrigin);
  assert.equal(await noOrigin.header(), HttpStatus.SWITCHING_PROTOCOLS);
  assert.equal((await noOrigin.next()).type, "room.snapshot");
});

test("an idle room sends heartbeat events without changing its revision", async (t) => {
  const app = Fastify({ logger: false });
  attachRoomLive(app, origin, async (_id, seat) => ({ ...room, selfSeat: seat }), 30);
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const client = await connect(Number(new URL(address).port), issueSocketTicket(room.id, 1).ticket);
  t.after(async () => { client.socket.destroy(); await app.close(); });
  assert.equal(await client.header(), HttpStatus.SWITCHING_PROTOCOLS);
  assert.equal((await client.next()).type, "room.snapshot");
  assert.equal((await client.next()).type, "player.presence");
  assert.deepEqual(await client.next("idle heartbeat"), { type: "room.heartbeat" });
});

test("a full send buffer disconnects only the slow peer, which can reconnect for the latest board", { timeout: 5000 }, async (t) => {
  const app = Fastify({ logger: false });
  let latest = room;
  attachRoomLive(app, origin, async (_id, seat) => ({ ...latest, selfSeat: seat }));
  const port = Number(new URL(await app.listen({ host: "127.0.0.1", port: 0 })).port);
  const clients: TestSocket[] = [];
  t.after(async () => {
    for (const client of clients) client.socket.destroy();
    await app.close();
  });
  const upgraded = new Promise<Socket>((resolve) => {
    app.server.once("upgrade", (_request, socket) => resolve(socket));
  });
  const slow = await connect(port, issueSocketTicket(room.id, 1).ticket);
  clients.push(slow);
  const slowSocket = await upgraded;
  assert.equal((await slow.next()).type, "room.snapshot");
  assert.equal((await slow.next()).type, "player.presence");

  const healthy = await connect(port, issueSocketTicket(room.id, 2).ticket);
  clients.push(healthy);
  assert.equal((await healthy.next()).type, "room.snapshot");
  assert.equal((await healthy.next()).type, "player.presence");

  const board = cloneBoard(room.board);
  board[0][0] = 5;
  latest = { ...room, board, revision: 1 };
  const move = { mutationId: randomUUID(), revision: 1, actorSeat: 2 as const, row: 0, col: 0, value: 5, isComplete: false };
  // Hold a synthetic server write in Node's buffer without relying on TCP timing.
  slowSocket.cork();
  slowSocket.write(Buffer.alloc(64 * 1024 - 1));
  const closed = once(slow.socket, "close");
  publishRoomMove(room.id, move);
  assert.deepEqual(await healthy.next("move"), { type: "cell.changed", ...move });
  await closed;
  assert.deepEqual(await healthy.next("slow peer disconnected"), { type: "player.presence", seat: 1, connected: false });

  const reconnected = await connect(port, issueSocketTicket(room.id, 1).ticket);
  clients.push(reconnected);
  assert.deepEqual(await reconnected.next("reconnect snapshot"), { type: "room.snapshot", snapshot: latest, connectedSeats: [1, 2] });
});
