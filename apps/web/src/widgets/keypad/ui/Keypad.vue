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
      :disabled="store.timeExpired || store.game?.isComplete || (store.gameMode === 'lives' && store.lives === 0)"
      @click="store.setValue(digit)"
    >
      {{ digit }}
    </button>
    <button type="button" :class="[styles.key, styles.clear]" :disabled="store.timeExpired || store.game?.isComplete || (store.gameMode === 'lives' && store.lives === 0)" @click="store.setValue(EMPTY)">
      Стереть
    </button>
  </div>
</template>
