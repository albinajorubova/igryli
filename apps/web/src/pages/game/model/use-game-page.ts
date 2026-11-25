import { onMounted, onUnmounted, watch } from "vue";
import { onBeforeRouteLeave, useRoute } from "vue-router";
import { useGameStore } from "@/entities/game";
import { useGameKeyboard } from "@/features/game-input";

export function useGamePage() {
  const route = useRoute();
  const store = useGameStore();
  useGameKeyboard();
  let timer: ReturnType<typeof setInterval> | undefined;

  async function loadGame(): Promise<void> {
    try { await store.load(String(route.params.id)); } catch { /* The store displays the loading error. */ }
  }

  async function reloadSaved(): Promise<void> {
    if (!window.confirm("Загрузить сохранённую сетку? Несохранённые ходы будут потеряны.")) return;
    try { await store.reloadSaved(); } catch { /* The store displays the loading error. */ }
  }

  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (!store.saveError) return;
    event.preventDefault();
    event.returnValue = "";
  }

  onBeforeRouteLeave(() => !store.saveError || window.confirm("Ход не сохранён. Выйти из игры и потерять его?"));
  watch(() => route.params.id, () => { void loadGame(); }, { immediate: true });

  onMounted(() => {
    window.addEventListener("beforeunload", warnBeforeUnload);
    timer = setInterval(() => store.tickTime(), 1000);
  });

  onUnmounted(() => {
    store.stopRoomLive();
    window.removeEventListener("beforeunload", warnBeforeUnload);
    clearInterval(timer);
  });

  return { store, loadGame, reloadSaved };
}
