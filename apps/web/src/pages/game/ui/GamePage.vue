<script setup lang="ts">
import { RouterLink } from "vue-router";
import { useGamePage } from "../model/use-game-page";
import GameToolbar from "@/widgets/game-toolbar/ui/GameToolbar.vue";
import Keypad from "@/widgets/keypad/ui/Keypad.vue";
import SudokuGrid from "@/widgets/sudoku-grid/ui/SudokuGrid.vue";
import styles from "./GamePage.module.scss";

const { store, loadGame, reloadSaved } = useGamePage();
</script>

<template>
  <section :class="styles.page">
    <div :class="styles.top">
      <RouterLink :class="styles.back" to="/">Назад</RouterLink>
      <h1 :class="styles.title">Игра</h1>
    </div>

    <p v-if="store.status === 'loading'" :class="styles.message">Загрузка игры…</p>
    <p v-else-if="store.game?.isComplete" :class="styles.done">Сетка решена.</p>
    <p v-else :class="[styles.message, store.messageTone === 'error' ? styles.error : '']" role="status">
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
