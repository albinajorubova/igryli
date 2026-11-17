<script setup lang="ts">
import { computed } from "vue";
import type { Difficulty } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import Button from "@/shared/ui/button/Button.vue";
import styles from "./GameToolbar.module.scss";

const store = useGameStore();

const labels: Record<Difficulty, string> = {
  easy: "Легко",
  medium: "Средне",
  hard: "Сложно",
};

const difficulty = computed(() =>
  store.game ? labels[store.game.difficulty] : "",
);

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

</script>

<template>
  <div :class="styles.bar">
    <p :class="styles.meta">{{ difficulty }} · {{ { relaxed: "По вайбу", timed: "На время", lives: "На жизни" }[store.gameMode] }}</p>
    <Button variant="ghost" @click="store.reset">Сбросить</Button>
    <Button variant="primary" :disabled="store.timeExpired || store.game?.isComplete || (store.gameMode === 'lives' && store.lives === 0)" @click="store.check">Проверить</Button>
  </div>
  <p v-if="store.game" :class="[styles.timer, store.timeExpired ? styles.lives : '']">{{ store.gameMode === "timed" ? "Осталось" : "Время игры" }}: {{ formatTime(store.gameMode === "timed" ? store.remainingSeconds : store.elapsedSeconds) }}</p>
  <p v-if="store.gameMode === 'lives'" :class="styles.lives">Жизни: {{ store.lives }} из 3</p>
</template>
