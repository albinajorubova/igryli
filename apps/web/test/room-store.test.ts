import assert from "node:assert/strict";
import test from "node:test";
import { createPinia, setActivePinia } from "pinia";
import { cloneBoard, type RoomSnapshot } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { gameApi } from "../src/entities/game/api/game";
import { useGameStore } from "../src/entities/game/model/store";

test("an invite is redeemed once, removed from the URL, and the room stays read only", async (t) => {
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
  t.after(() => { delete (globalThis as { window?: unknown }).window; });
  const snapshot: RoomSnapshot = {
    id: "room-1", puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE), difficulty: "easy",
    isComplete: false, createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z",
    mode: "duo", revision: 0, selfSeat: 2,
    players: [{ seat: 1, joinedAt: "2026-11-19T00:00:00.000Z" }, { seat: 2, joinedAt: "2026-11-19T00:00:00.000Z" }],
  };
  let joins = 0;
  t.mock.method(gameApi, "join", async (_id, invite) => {
    joins += 1;
    assert.equal(invite, "a".repeat(43));
    return { snapshot, playerCredential: "b".repeat(43) };
  });
  t.mock.method(gameApi, "get", async (_id, credential) => {
    assert.equal(credential, "b".repeat(43));
    return snapshot;
  });
  setActivePinia(createPinia());
  const store = useGameStore();
  await store.load("room-1");
  assert.equal(store.room?.selfSeat, 2);
  assert.equal(store.canEdit, false);
  assert.equal(values.get("sudoku-room-player:room-1"), "b".repeat(43));
  assert.equal(location.hash, "");
  await store.load("room-1");
  assert.equal(store.room?.selfSeat, 2);
  assert.equal(joins, 1);
});
