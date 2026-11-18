<script setup lang="ts">
import { DIGITS, EMPTY } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import s from "./Keypad.module.scss";

const store = useGameStore();
</script>

<template>
  <div :class="s.keypad" aria-label="Цифры">
    <button
      v-for="digit in DIGITS"
      :key="digit"
      type="button"
      :class="s.key"
      :disabled="!store.canEdit"
      @click="store.setValue(digit)"
    >
      {{ digit }}
    </button>
    <button type="button" :class="[s.key, s.clear]" :disabled="!store.canEdit" @click="store.setValue(EMPTY)">
      Стереть
    </button>
  </div>
</template>
