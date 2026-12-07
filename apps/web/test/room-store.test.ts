import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, type RoomSnapshot } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { gameApi } from "@/entities/game/api/game";
import { useGameStore } from "@/entities/game/model/store";
import { roomInviteLink } from "@/entities/game/model/room-credential";

test("a lost join response reuses the saved credential and keeps the room read only while offline", async (t) => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  const location = { hash: `#invite=${"a".repeat(43)}`, pathname: "/game/room-1", search: "" };
  const history = { state: {}, replaceState: (_state: unknown, _title: string, url: string) => {
    assert.equal(url, "/game/room-1");
    location.hash = "";
  } };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location, history } });
  const previousWebSocket = globalThis.WebSocket;
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: undefined });
  t.after(() => {
    delete (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: previousWebSocket });
  });
  const snapshot: RoomSnapshot = {
    id: "room-1", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), difficulty: "easy",
    isComplete: false, createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z",
    mode: "duo", revision: 0, selfSeat: 2,
    settings: { difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false }, remainingLives: 3,
    players: [{ seat: 1, joinedAt: "2026-11-19T00:00:00.000Z" }, { seat: 2, joinedAt: "2026-11-19T00:00:00.000Z" }],
  };
  const prepare = t.mock.method(gameApi, "prepareJoin", async () => ({ playerCredential: "b".repeat(43) }));
  let joins = 0;
  t.mock.method(gameApi, "join", async (_id: string, invite: string, credential: string) => {
    joins += 1;
    assert.equal(invite, "a".repeat(43));
    assert.equal(credential, "b".repeat(43));
    assert.equal(values.get("sudoku-room-player:room-1"), credential);
    if (joins === 1) throw new Error("Join response lost");
    return { snapshot };
  });
  t.mock.method(gameApi, "get", async (_id: string, credential?: string) => {
    assert.equal(credential, "b".repeat(43));
    return snapshot;
  });
  setActivePinia(createPinia());
  await assert.rejects(useGameStore().load("room-1"), /Join response lost/);
  assert.notEqual(location.hash, "");
  setActivePinia(createPinia());
  const store = useGameStore();
  await store.load("room-1");
  assert.equal(store.room?.selfSeat, 2);
  assert.equal(store.canEdit, false);
  assert.equal(values.get("sudoku-room-player:room-1"), "b".repeat(43));
  assert.equal(location.hash, "");
  await store.load("room-1");
  assert.equal(store.room?.selfSeat, 2);
  assert.equal(joins, 2);
  assert.equal(prepare.mock.callCount(), 1);
});

test("initial room read reports invalid access and a missing room", async (t) => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => "b".repeat(43),
  } });
  for (const [code, expected] of [[401, /ссылку-приглашение/], [404, /новую на главной/]] as const) {
    const read = t.mock.method(gameApi, "get", async () => {
      throw Object.assign(new Error("unavailable"), { isAxiosError: true, response: { status: code } });
    });
    setActivePinia(createPinia());
    const store = useGameStore();
    await assert.rejects(store.load("room-1"));
    assert.equal(store.status, "error");
    assert.match(store.message, expected);
    read.mock.restore();
  }
});

test("creating a room saves the creator seat and a reloadable invite link", async (t) => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "http://localhost:5173" } } });
  t.after(() => { delete (globalThis as { window?: unknown }).window; });
  const settings = { difficulty: "easy" as const, playMode: "relaxed" as const, feedbackMode: "off" as const, hints: false };
  t.mock.method(gameApi, "createDuo", async () => ({
    snapshot: {
      id: "room-created", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), difficulty: "easy" as const,
      isComplete: false, createdAt: "2026-11-25T00:00:00.000Z", updatedAt: "2026-11-25T00:00:00.000Z",
      mode: "duo" as const, revision: 0, selfSeat: 1 as const, settings, remainingLives: 3,
      players: [{ seat: 1 as const, joinedAt: "2026-11-25T00:00:00.000Z" }],
    },
    playerCredential: "a".repeat(43), inviteToken: "b".repeat(43),
  }));
  setActivePinia(createPinia());
  const store = useGameStore();
  assert.equal(await store.startRoom(settings), "room-created");
  assert.equal(values.get("sudoku-room-player:room-created"), "a".repeat(43));
  assert.equal(roomInviteLink("room-created"), `http://localhost:5173/game/room-created#invite=${"b".repeat(43)}`);
});
