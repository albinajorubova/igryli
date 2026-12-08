import { nextTick, onUnmounted, ref, watch } from "vue";
import { isAxiosError } from "axios";
import { useRouter } from "vue-router";
import { gameSettingsSchema, type Difficulty, type SessionMode } from "@sudoku/shared";
import { playModeLabel, useGameStore, type FeedbackMode, type PlayMode } from "@/entities/game";

const modes: { value: PlayMode; title: string; detail: string }[] = [
  { value: "relaxed", title: playModeLabel("relaxed"), detail: "Играйте без ограничений. Время просто показывает длительность партии." },
  { value: "timed", title: playModeLabel("timed"), detail: "Решите сетку до конца таймера. Лимит зависит от сложности." },
  { value: "lives", title: playModeLabel("lives"), detail: "Три ошибки — и игра останавливается. Неверные клетки видны сразу." },
];

export function useGameSettings(sessionMode: SessionMode) {
  const router = useRouter();
  const store = useGameStore();
  const open = ref(false);
  const step = ref(0);
  const difficulty = ref<Difficulty>("easy");
  const mode = ref<PlayMode>("relaxed");
  const feedback = ref<FeedbackMode>("off");
  const hints = ref(false);
  const error = ref("");
  const submitting = ref(false);
  const dialog = ref<HTMLElement | null>(null);
  const trigger = ref<HTMLElement | null>(null);

  function close(): void {
    if (submitting.value) return;
    open.value = false;
    void nextTick(() => trigger.value?.focus());
  }

  function onDialogKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") close();
    if (event.key !== "Tab" || !dialog.value) return;
    const focusables = Array.from(dialog.value.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)"));
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  async function startGame(): Promise<void> {
    error.value = "";
    submitting.value = true;
    try {
      const settings = gameSettingsSchema.parse({
        difficulty: difficulty.value,
        playMode: mode.value,
        feedbackMode: mode.value === "lives" ? "always" : feedback.value,
        hints: mode.value !== "lives" && feedback.value === "check" && hints.value,
      });
      if (sessionMode === "duo") {
        const id = await store.startRoom(settings);
        open.value = false;
        await router.push({ name: "game", params: { id } });
        return;
      }
      const id = await store.start(settings);
      open.value = false;
      await router.push({ name: "game", params: { id } });
    } catch (cause) {
      error.value = isAxiosError(cause) && cause.response?.data?.error === "account_session_required"
        ? "Сессия истекла. Закройте настройки и войдите в аккаунт снова."
        : sessionMode === "duo" ? "Не удалось создать комнату. Попробуйте ещё раз." : "Не удалось создать игру. Проверьте, что API запущен.";
    } finally {
      submitting.value = false;
    }
  }

  watch(open, async (value) => {
    document.body.style.overflow = value ? "hidden" : "";
    if (value) {
      step.value = 0;
      error.value = "";
      await nextTick();
      dialog.value?.focus();
    }
  });
  onUnmounted(() => { document.body.style.overflow = ""; });

  return { open, step, difficulty, mode, feedback, hints, error, submitting, dialog, trigger,
    modes, close, onDialogKeydown, startGame };
}
