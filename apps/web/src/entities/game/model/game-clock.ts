import { computed, ref, type Ref } from "vue";
import { timeLimitSeconds, type GameDto } from "@sudoku/shared";
import type { GameMode } from "./play-settings";

export function useGameClock(game: Ref<GameDto | null>, mode: Ref<GameMode>) {
  const startedAt = ref(Date.now());
  const finishedAt = ref<number | null>(null);
  const now = ref(Date.now());
  const elapsedSeconds = computed(() => Math.max(0, Math.floor(((finishedAt.value ?? now.value) - startedAt.value) / 1000)));
  const remainingSeconds = computed(() => game.value ? Math.max(0, timeLimitSeconds(game.value.difficulty) - elapsedSeconds.value) : 0);
  const timeExpired = computed(() => !!game.value && mode.value === "timed" && remainingSeconds.value === 0 && !game.value.isComplete);

  function begin(): void {
    startedAt.value = Date.now();
    finishedAt.value = null;
    now.value = startedAt.value;
  }

  function restore(start: number, finish: number | null): void {
    startedAt.value = start;
    finishedAt.value = finish;
    now.value = Date.now();
  }

  function finish(): void {
    finishedAt.value = Date.now();
  }

  function tick(): void {
    now.value = Date.now();
  }

  return { startedAt, finishedAt, elapsedSeconds, remainingSeconds, timeExpired, begin, restore, finish, tick };
}
