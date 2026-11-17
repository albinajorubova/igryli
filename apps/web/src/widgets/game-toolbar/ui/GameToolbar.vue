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
</script>

<template>
  <div :class="styles.bar">
    <p :class="styles.meta">{{ difficulty }}</p>
    <Button variant="ghost" @click="store.reset">Сбросить</Button>
    <Button variant="primary" @click="store.check">Проверить</Button>
  </div>
</template>
