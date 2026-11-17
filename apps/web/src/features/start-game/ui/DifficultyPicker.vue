<script setup lang="ts">
import { DIFFICULTIES, type Difficulty } from "@sudoku/shared";
import styles from "./DifficultyPicker.module.scss";

defineProps<{
  modelValue: Difficulty;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: Difficulty];
}>();

const labels: Record<Difficulty, { title: string; hint: string }> = {
  easy: { title: "Легко", hint: "Больше подсказок, спокойный старт" },
  medium: { title: "Средне", hint: "Обычная сетка на 15–20 минут" },
  hard: { title: "Сложно", hint: "Меньше цифр, больше поиска" },
};
</script>

<template>
  <div :class="styles.list" role="listbox" aria-label="Сложность">
    <button
      v-for="level in DIFFICULTIES"
      :key="level"
      type="button"
      role="option"
      :class="styles.option"
      :data-active="modelValue === level"
      :aria-selected="modelValue === level"
      @click="emit('update:modelValue', level)"
    >
      <span :class="styles.title">{{ labels[level].title }}</span>
      <span :class="styles.hint">{{ labels[level].hint }}</span>
    </button>
  </div>
</template>
