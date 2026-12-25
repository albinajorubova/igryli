import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyBoard, gameSettingsSchema, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { createGameClient } from "../src/entities/game/api/game-client";
import { RoomSocket, type RoomSocketState } from "../src/entities/game/api/room-socket";

class FakeSocket {
  static instances: FakeSocket[] = [];
  onopen?: () => void;
  onmessage?: (message: { data: string }) => void;
  onclose?: () => void;
  closed = false;

  constructor() {
    FakeSocket.instances.push(this);
  }

  emit(event: SocketEvent): void {
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  close(): void {
    this.closed = true;
    this.onclose?.();
  }
}

const createdAt = "2026-12-01T00:00:00.000Z";
const room: RoomSnapshot = {
  id: "room", puzzle: emptyBoard(), board: emptyBoard(), difficulty: "easy", isComplete: false,
  createdAt, updatedAt: createdAt, mode: "duo", revision: 3, selfSeat: 1, remainingLives: 3,
  settings: gameSettingsSchema.parse({ difficulty: "easy" }), players: [{ seat: 1, joinedAt: createdAt }],
};
const credential = "a".repeat(43);
const snapshotEvent = (revision: number): SocketEvent => ({
  type: "room.snapshot", snapshot: { ...room, revision }, connectedSeats: [1],
});

test("a refresh timeout closes a heartbeating socket and recovery waits for a new snapshot", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  FakeSocket.instances = [];
  const original = globalThis.WebSocket;
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeSocket });
  t.after(() => Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: original }));
  let tickets = 0;
  let refreshes = 0;
  const moves = [{ gameId: room.id, revision: 6, actorSeat: 2, row: 0, col: 0, value: 5 }] as const;
  const client = createGameClient("https://api.example.test", async (url, init) => {
    if (String(url).endsWith("/socket-ticket")) {
      tickets += 1;
      return Response.json({ ticket: String(tickets).repeat(43), expiresAt: createdAt });
    }
    refreshes += 1;
    if (refreshes !== 1) return Response.json({ ...room, revision: 6, moves });
    const signal = init?.signal;
    assert.ok(signal);
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  const states: RoomSocketState[] = [];
  const socket = new RoomSocket(client, (state) => states.push(state), () => {});
  t.after(() => socket.disconnect());

  await socket.connect(room.id, credential);
  const first = FakeSocket.instances[0];
  assert.deepEqual(states, ["connecting"]);
  first.onopen?.();
  first.emit(snapshotEvent(3));
  assert.equal(socket.state, "ready");

  const refreshed = t.mock.fn((_snapshot: RoomSnapshot) => {});
  const pending = socket.resync(room.id, credential, 5, refreshed);
  assert.equal(socket.state, "syncing");
  t.mock.timers.tick(9_000);
  first.emit({ type: "room.heartbeat" });
  t.mock.timers.tick(1_000);
  await pending;
  assert.equal(refreshed.mock.callCount(), 0);
  assert.equal(socket.state, "disconnected");
  assert.equal(first.closed, true);

  await socket.connect(room.id, credential);
  assert.equal(tickets, 2);
  const replacement = FakeSocket.instances[1];
  replacement.onopen?.();
  first.emit(snapshotEvent(5));
  assert.equal(socket.state, "syncing");
  replacement.emit(snapshotEvent(5));
  assert.equal(socket.state, "ready");

  await socket.resync(room.id, credential, 6, refreshed);
  assert.equal(refreshed.mock.callCount(), 1);
  assert.equal(refreshed.mock.calls[0].arguments[0].revision, 6);
  assert.deepEqual(refreshed.mock.calls[0].arguments[0].moves, moves);
  assert.equal(socket.state, "ready");
  assert.equal(replacement.closed, false);
});

test("a socket that never opens times out even without a close event", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  FakeSocket.instances = [];
  const original = globalThis.WebSocket;
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeSocket });
  t.after(() => Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: original }));
  const client = createGameClient("https://api.example.test", async () =>
    Response.json({ ticket: "b".repeat(43), expiresAt: createdAt }));
  const states: RoomSocketState[] = [];
  const socket = new RoomSocket(client, (state) => states.push(state), () => {});
  t.after(() => socket.disconnect());

  await socket.connect(room.id, credential);
  const first = FakeSocket.instances[0];
  assert.ok(first);
  first.onclose = undefined;
  t.mock.timers.tick(10_000);
  assert.equal(first.closed, true);
  assert.deepEqual(states, ["connecting", "disconnected"]);
  first.closed = false;
  first.onopen?.();
  assert.equal(first.closed, true);
  first.emit(snapshotEvent(3));
  assert.equal(socket.state, "disconnected");
});

test("a second revision gap keeps editing disabled if the in-flight snapshot is too old", async (t) => {
  FakeSocket.instances = [];
  const original = globalThis.WebSocket;
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeSocket });
  t.after(() => Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: original }));
  let resolveRefresh!: (response: Response) => void;
  const refresh = new Promise<Response>((resolve) => { resolveRefresh = resolve; });
  const client = createGameClient("https://api.example.test", async (url) =>
    String(url).endsWith("/socket-ticket")
      ? Response.json({ ticket: "b".repeat(43), expiresAt: createdAt })
      : refresh,
  );
  const socket = new RoomSocket(client, () => {}, () => {});
  t.after(() => socket.disconnect());
  await socket.connect(room.id, credential);
  FakeSocket.instances[0].emit(snapshotEvent(3));

  const refreshed = t.mock.fn();
  const pending = socket.resync(room.id, credential, 5, refreshed);
  await socket.resync(room.id, credential, 7, refreshed);
  resolveRefresh(Response.json({ ...room, revision: 5 }));
  await pending;
  assert.equal(refreshed.mock.callCount(), 0);
  assert.equal(socket.state, "disconnected");
});
