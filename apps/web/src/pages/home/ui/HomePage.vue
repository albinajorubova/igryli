<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import type { Difficulty } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import DifficultyPicker from "@/features/start-game/ui/DifficultyPicker.vue";
import Button from "@/shared/ui/button/Button.vue";
import styles from "./HomePage.module.scss";

const router = useRouter();
const store = useGameStore();
const difficulty = ref<Difficulty>("easy");
const error = ref("");

async function startGame(): Promise<void> {
  error.value = "";
  try {
    const id = await store.start(difficulty.value);
    await router.push({ name: "game", params: { id } });
  } catch {
    error.value = "Не удалось создать игру. Проверьте, что API запущен.";
  }
}
</script>

<template>
  <section :class="styles.page">
    <div :class="styles.lead">
      <p :class="styles.kicker">Сетка 9×9</p>
      <h1 :class="styles.title">Судоку</h1>
      <p :class="styles.text">
        Выберите сложность. Цифры в клетке не должны повторяться в строке, столбце и квадрате 3×3.
      </p>
    </div>

    <DifficultyPicker v-model="difficulty" />

    <div :class="styles.actions">
      <Button variant="primary" :disabled="store.status === 'loading'" @click="startGame">
        {{ store.status === "loading" ? "Собираем сетку…" : "Новая игра" }}
      </Button>
      <p v-if="error" :class="styles.error">{{ error }}</p>
    </div>
  </section>
</template>
