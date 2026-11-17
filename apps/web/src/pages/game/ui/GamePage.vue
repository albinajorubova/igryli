<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { EMPTY, type Digit } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import GameToolbar from "@/widgets/game-toolbar/ui/GameToolbar.vue";
import Keypad from "@/widgets/keypad/ui/Keypad.vue";
import SudokuGrid from "@/widgets/sudoku-grid/ui/SudokuGrid.vue";
import styles from "./GamePage.module.scss";

const route = useRoute();
const router = useRouter();
const store = useGameStore();
let timer: ReturnType<typeof setInterval> | undefined;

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
  timer = setInterval(() => store.tickTime(), 1000);
  try {
    await store.load(String(route.params.id));
  } catch {
    await router.replace({ name: "home" });
  }
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  clearInterval(timer);
});
</script>

<template>
  <section :class="styles.page">
    <div :class="styles.top">
      <RouterLink :class="styles.back" to="/">Назад</RouterLink>
      <h1 :class="styles.title">Игра</h1>
    </div>

    <p v-if="store.game?.isComplete" :class="styles.done">Сетка решена.</p>
    <p v-else :class="[styles.message, store.message.includes('неверн') || store.message.includes('повтор') ? styles.error : '']">
      {{ store.message }}
    </p>

    <GameToolbar />
    <SudokuGrid />
    <Keypad />
  </section>
</template>
