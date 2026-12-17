import { onMounted, onUnmounted, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";
import { isAxiosError } from "axios";
import { useGameStore } from "@/entities/game";
import { useGameKeyboard } from "@/features/game-input";

export function useGamePage() {
  const route = useRoute();
  const router = useRouter();
  const store = useGameStore();
  useGameKeyboard();
  let timer: ReturnType<typeof setInterval> | undefined;
  const replaying = ref(false);
  const replayError = ref("");

  async function loadGame(): Promise<void> {
    replayError.value = "";
    try { await store.load(String(route.params.id), route.query.history === "1"); } catch { /* The store displays the loading error. */ }
  }

  async function replayGame(): Promise<void> {
    if (replaying.value) return;
    const sourcePath = route.fullPath;
    replaying.value = true;
    replayError.value = "";
    try {
      const id = await store.replay();
      if (route.fullPath !== sourcePath) return;
      if (id === route.params.id) await loadGame();
      else await router.push({ name: "game", params: { id } });
    } catch (error) {
      if (route.fullPath === sourcePath) replayError.value = isAxiosError(error) && error.response?.data?.error === "account_session_required"
        ? "Сессия истекла. Откройте аккаунт и войдите снова."
        : "Не удалось создать повтор. Попробуйте ещё раз.";
    } finally {
      replaying.value = false;
    }
  }

  async function reloadSaved(): Promise<void> {
    if (!window.confirm("Загрузить сохранённую сетку? Несохранённые ходы будут потеряны.")) return;
    try { await store.reloadSaved(); } catch { /* The store displays the loading error. */ }
  }

  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (!store.pendingSoloSave && !store.saveError) return;
    event.preventDefault();
    event.returnValue = "";
  }

  async function confirmNavigation(): Promise<boolean> {
    if (store.pendingSoloSave) {
      await new Promise<void>((resolve) => {
        const stop = watch(() => store.pendingSoloSave, (pending) => {
          if (pending) return;
          stop();
          resolve();
        });
      });
    }
    return !store.saveError || window.confirm("Ход не сохранён. Выйти из игры и потерять его?");
  }

  onBeforeRouteLeave(confirmNavigation);
  onBeforeRouteUpdate((to, from) => {
    if (to.params.id !== from.params.id || to.query.history !== from.query.history) return confirmNavigation();
  });
  watch([() => route.params.id, () => route.query.history], () => { void loadGame(); }, { immediate: true });

  onMounted(() => {
    window.addEventListener("beforeunload", warnBeforeUnload);
    timer = setInterval(() => store.tickTime(), 1000);
  });

  onUnmounted(() => {
    store.stopRoomLive();
    window.removeEventListener("beforeunload", warnBeforeUnload);
    clearInterval(timer);
  });

  return { store, loadGame, reloadSaved, replayGame, replaying, replayError };
}
