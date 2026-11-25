import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { gameApi } from "../src/entities/game/api/game";
import { useGameStore } from "../src/entities/game/model/store";

const credential = "a".repeat(43);
const room: RoomSnapshot = {
  id: "live-room", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), difficulty: "easy",
  isComplete: false, createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z",
  mode: "duo", revision: 0, selfSeat: 1,
  players: [{ seat: 1, joinedAt: "2026-11-19T00:00:00.000Z" }, { seat: 2, joinedAt: "2026-11-19T00:00:00.000Z" }],
};

class FakeSocket {
  static instances: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string, readonly protocols: string[]) {
    FakeSocket.instances.push(this);
  }

  emit(event: SocketEvent): void {
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  close(): void { this.onclose?.(); }
}

test("room edits wait for a snapshot, apply remote moves and resync on a revision gap", async (t) => {
  FakeSocket.instances = [];
  const values = new Map([["sudoku-room-player:live-room", credential]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    location: { hash: "", href: "http://localhost:5173/game/live-room" },
  } });
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeSocket });
  t.after(() => {
    delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { WebSocket?: unknown }).WebSocket;
  });
  let persisted = room;
  let reads = 0;
  t.mock.method(gameApi, "get", async () => { reads += 1; return persisted; });
  t.mock.method(gameApi, "socketTicket", async () => ({ ticket: "b".repeat(43), expiresAt: room.createdAt }));
  t.mock.method(gameApi, "move", async (_id, command) => {
    assert.equal(command.expectedValue, 0);
    return { ...command, actorSeat: 1 as const, revision: 1, isComplete: false };
  });
  setActivePinia(createPinia());
  const store = useGameStore();
  await store.load(room.id);
  assert.equal(store.canEdit, false);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const socket = FakeSocket.instances[0];
  assert.ok(socket);
  assert.deepEqual(socket.protocols, ["sudoku.v1", `ticket.${"b".repeat(43)}`]);
  socket.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1, 2] });
  assert.equal(store.canEdit, true);
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(store.room?.board[0][0], 5);
  assert.equal(store.room?.revision, 1);
  socket.emit({ type: "cell.changed", mutationId: "4fb8bf78-cdc1-40c6-a887-9686eb3203bb", revision: 2,
    actorSeat: 2, row: 0, col: 0, value: 0, isComplete: false });
  assert.equal(store.room?.board[0][0], 0);
  const board = cloneBoard(room.board);
  board[0][1] = 4;
  persisted = { ...room, board, revision: 3 };
  socket.emit({ type: "cell.changed", mutationId: "4fb8bf78-cdc1-40c6-a887-9686eb3203bb", revision: 4,
    actorSeat: 2, row: 0, col: 1, value: 3, isComplete: false });
  assert.equal(store.canEdit, false);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(reads, 2);
  assert.equal(store.room?.board[0][1], 4);
  socket.close();
  assert.equal(store.canEdit, false);
  await new Promise<void>((resolve) => setTimeout(resolve, 1100));
  const reconnected = FakeSocket.instances[1];
  assert.ok(reconnected);
  reconnected.emit({ type: "room.snapshot", snapshot: persisted, connectedSeats: [1] });
  assert.equal(store.canEdit, true);
  assert.equal(store.room?.board[0][1], 4);
  store.stopRoomLive();
  assert.equal(store.canEdit, false);
});
