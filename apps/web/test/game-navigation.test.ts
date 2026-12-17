import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createPinia } from "pinia";
import { createRenderer, h } from "vue";
import { createMemoryHistory, createRouter, isNavigationFailure, NavigationFailureType, RouterView } from "vue-router";
import { cloneBoard, type Board } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { gameApi, useGameStore } from "@/entities/game";
import { useGamePage } from "@/pages/game/model/use-game-page";

test("game navigation waits for queued moves and keeps a failed move available for retry", { timeout: 5000 }, async (t) => {
  const browser = Object.assign(new EventTarget(), {
    location: { hash: "" },
    confirm: t.mock.fn(() => false),
  });
  for (const [name, value] of Object.entries({ window: browser, localStorage: { getItem: () => null } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const snapshot = (id: string) => ({
    id, mode: "solo" as const, puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE),
    difficulty: "easy" as const, revision: 0, isComplete: false,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  });
  t.mock.method(gameApi, "get", async (id: string) => snapshot(id));
  let releaseFirst!: () => void;
  const firstSave = new Promise<void>((resolve) => { releaseFirst = resolve; });
  let releaseFailure!: () => void;
  const failedSave = new Promise<void>((resolve) => { releaseFailure = resolve; });
  const savedDigits: number[] = [];
  t.mock.method(gameApi, "save", async (id: string, board: Board, revision: number) => {
    if (id === "second") {
      await failedSave;
      throw new Error("Offline");
    }
    if (revision === 0) await firstSave;
    savedDigits.push(board[0][0]);
    return { ...snapshot(id), board, revision: revision + 1 };
  });

  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: "/", component: { render: () => null } },
    { path: "/game/:id", component: { setup() { useGamePage(); return () => null; } } },
  ] });
  const pinia = createPinia();
  const { createApp } = createRenderer({
    createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
    parentNode: () => null, nextSibling: () => null,
    insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  });
  const app = createApp({ render: () => h(RouterView) }).use(pinia).use(router);
  await router.push("/game/first");
  app.mount({});
  try {
    const store = useGameStore(pinia);
    await setImmediate();
    store.select({ row: 0, col: 0 });
    const firstMove = store.setValue(5);
    const secondMove = store.setValue(3);

    const navigation = router.push("/game/second");
    await setImmediate();
    assert.equal(router.currentRoute.value.path, "/game/first");
    const unload = new Event("beforeunload", { cancelable: true });
    browser.dispatchEvent(unload);
    assert.equal(unload.defaultPrevented, true);

    releaseFirst();
    await Promise.all([firstMove, secondMove, navigation]);
    assert.deepEqual(savedDigits, [5, 3]);
    assert.equal(router.currentRoute.value.path, "/game/second");
    assert.equal(browser.dispatchEvent(new Event("beforeunload", { cancelable: true })), true);

    store.select({ row: 0, col: 0 });
    const failedMove = store.setValue(4);
    const leave = router.push("/");
    await setImmediate();
    assert.equal(browser.confirm.mock.callCount(), 0);
    releaseFailure();
    await failedMove;
    assert.ok(isNavigationFailure(await leave, NavigationFailureType.aborted));
    assert.equal(router.currentRoute.value.path, "/game/second");
    assert.equal(store.saveError, true);
    assert.equal(store.game?.board[0][0], 4);
    assert.equal(browser.confirm.mock.callCount(), 1);
  } finally {
    app.unmount();
  }
});
