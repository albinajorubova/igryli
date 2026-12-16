import assert from "node:assert/strict";
import test from "node:test";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter } from "vue-router";
import { gameSettingsSchema } from "@sudoku/shared";
import { useGameSettings, type RoomSettingsEditor } from "@/features/start-game/model/use-game-settings";

test("the room wizard opens on saved settings and submits against the revision it opened", async () => {
  const saved: unknown[] = [];
  const room: RoomSettingsEditor = {
    settings: gameSettingsSchema.parse({ difficulty: "medium", playMode: "lives", feedbackMode: "always" }),
    revision: 3,
    save: async (settings, revision) => { saved.push({ settings, revision }); return false; },
  };
  let wizard!: ReturnType<typeof useGameSettings>;
  const app = createSSRApp({ setup() { wizard = useGameSettings(() => room); return () => null; } });
  app.use(createPinia());
  app.use(createRouter({ history: createMemoryHistory(), routes: [] }));
  await renderToString(app);

  wizard.show();
  assert.equal(wizard.difficulty.value, "medium");
  assert.equal(wizard.mode.value, "lives");
  room.revision = 4;
  wizard.mode.value = "timed";
  await wizard.submit();
  assert.deepEqual(saved, [{
    revision: 3, settings: { difficulty: "medium", playMode: "timed", feedbackMode: "off", hints: false },
  }]);
  assert.equal(wizard.open.value, true);
  assert.match(wizard.error.value, /Не удалось сохранить/);
});
