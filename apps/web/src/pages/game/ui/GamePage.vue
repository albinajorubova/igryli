<script setup lang="ts">
import { onMounted, onUnmounted, watch } from "vue";
import { onBeforeRouteLeave, RouterLink, useRoute } from "vue-router";
import { EMPTY, type Digit } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import GameToolbar from "@/widgets/game-toolbar/ui/GameToolbar.vue";
import Keypad from "@/widgets/keypad/ui/Keypad.vue";
import SudokuGrid from "@/widgets/sudoku-grid/ui/SudokuGrid.vue";
import styles from "./GamePage.module.scss";

const route = useRoute();
const store = useGameStore();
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

function onKeydown(event: KeyboardEvent): void {
  if (event.target instanceof HTMLInputElement) return;
  if (event.key >= "1" && event.key <= "9") {
    void store.setValue(Number(event.key) as Digit);
    return;
  }

  if (event.key === "Backspace" || event.key === "Delete" || event.key === "0") {
    void store.setValue(EMPTY);
    return;
  }

  const moves: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  };

  const move = moves[event.key];
  if (move) {
    event.preventDefault();
    store.moveSelection(move[0], move[1]);
  }
}

onMounted(async () => {
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("beforeunload", warnBeforeUnload);
  timer = setInterval(() => store.tickTime(), 1000);
});

watch(() => route.params.id, () => { void loadGame(); }, { immediate: true });

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("beforeunload", warnBeforeUnload);
  clearInterval(timer);
});
</script>

<template>
  <section :class="styles.page">
    <div :class="styles.top">
      <RouterLink :class="styles.back" to="/">Назад</RouterLink>
      <h1 :class="styles.title">Игра</h1>
    </div>

    <p v-if="store.status === 'loading'" :class="styles.message">Загрузка игры…</p>
    <p v-else-if="store.game?.isComplete" :class="styles.done">Сетка решена.</p>
    <p v-else :class="[styles.message, store.saveError || store.status === 'error' || store.message.includes('неверн') || store.message.includes('повтор') ? styles.error : '']" role="status">
      {{ store.message }}
    </p>

    <div v-if="store.saveError" :class="styles.recovery">
      <button type="button" :disabled="store.saving" @click="store.retrySave">Повторить сохранение</button>
      <button type="button" :disabled="store.saving" @click="reloadSaved">Загрузить сохранённую сетку</button>
    </div>
    <button v-if="store.status === 'error'" type="button" @click="loadGame">Повторить загрузку</button>

    <template v-if="store.game && store.status === 'ready'">
      <GameToolbar />
      <SudokuGrid />
      <Keypad />
    </template>
  </section>
</template>
