<script setup lang="ts">
import { DIFFICULTIES, type Difficulty } from "@sudoku/shared";
import s from "./DifficultyPicker.module.scss";

defineProps<{
  modelValue: Difficulty;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: Difficulty];
}>();

const labels: Record<Difficulty, { title: string; hint: string }> = {
  easy: { title: "Легко", hint: "40 открытых цифр" },
  medium: { title: "Средне", hint: "32 открытые цифры" },
  hard: { title: "Сложно", hint: "26 открытых цифр" },
};
</script>

<template>
  <div :class="s.list" role="listbox" aria-label="Сложность">
    <button
      v-for="level in DIFFICULTIES"
      :key="level"
      type="button"
      role="option"
      :class="s.option"
      :data-active="modelValue === level"
      :aria-selected="modelValue === level"
      @click="emit('update:modelValue', level)"
    >
      <span :class="s.title">{{ labels[level].title }}</span>
      <span :class="s.hint">{{ labels[level].hint }}</span>
    </button>
  </div>
</template>
