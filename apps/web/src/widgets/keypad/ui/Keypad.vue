<script setup lang="ts">
import { DIGITS, EMPTY } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import styles from "./Keypad.module.scss";

const store = useGameStore();
</script>

<template>
  <div :class="styles.keypad" aria-label="Цифры">
    <button
      v-for="digit in DIGITS"
      :key="digit"
      type="button"
      :class="styles.key"
      @click="store.setValue(digit)"
    >
      {{ digit }}
    </button>
    <button type="button" :class="[styles.key, styles.clear]" @click="store.setValue(EMPTY)">
      Стереть
    </button>
  </div>
</template>
