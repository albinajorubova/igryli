import type { TestContext } from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { PUZZLE } from "../../../../packages/shared/test/fixtures";
import { gameApi } from "@/entities/game/api/game";
import { useGameStore } from "@/entities/game/model/store";

export const credential = "a".repeat(43);
export const ticket = "b".repeat(43);
export const room: RoomSnapshot = {
  id: "live-room", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), difficulty: "easy",
  isComplete: false, createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z",
  mode: "duo", revision: 0, selfSeat: 1,
  settings: { difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false }, remainingLives: 3,
  players: [{ seat: 1, joinedAt: "2026-11-19T00:00:00.000Z" }, { seat: 2, joinedAt: "2026-11-19T00:00:00.000Z" }],
};

export class FakeSocket {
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

export function setupRoomBrowser(t: TestContext, initialValues: Iterable<readonly [string, string]> = []) {
  FakeSocket.instances = [];
  const values = new Map<string, string>([[`sudoku-room-player:${room.id}`, credential], ...initialValues]);
  const originals = (["localStorage", "window", "WebSocket"] as const)
    .map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    location: { hash: "", href: `http://localhost:5173/game/${room.id}` },
  } });
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeSocket });
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return values;
}

export function mockRoomApi(t: TestContext, get: typeof gameApi.get = async () => room): void {
  t.mock.method(gameApi, "get", get);
  t.mock.method(gameApi, "socketTicket", async () => ({ ticket, expiresAt: room.createdAt }));
}

export function createRoomStore(t: TestContext) {
  setActivePinia(createPinia());
  const store = useGameStore();
  t.after(() => store.stopRoomLive());
  return store;
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

export const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
