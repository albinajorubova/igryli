<script setup lang="ts">
import { RouterLink } from "vue-router";
import { useGamePage } from "../model/use-game-page";
import GameToolbar from "@/widgets/game-toolbar/ui/GameToolbar.vue";
import Keypad from "@/widgets/keypad/ui/Keypad.vue";
import SudokuGrid from "@/widgets/sudoku-grid/ui/SudokuGrid.vue";
import s from "./GamePage.module.scss";

const { store, loadGame, reloadSaved } = useGamePage();
</script>

<template>
  <section :class="s.page">
    <div :class="s.top">
      <RouterLink :class="s.back" to="/">Назад</RouterLink>
      <h1 :class="s.title">{{ store.room ? "Комната" : "Игра" }}</h1>
    </div>

    <p v-if="store.status === 'loading'" :class="s.message">Загрузка игры…</p>
    <p v-else-if="store.game?.isComplete" :class="s.done">Сетка решена.</p>
    <p v-else-if="store.room" :class="s.message" role="status">
      В комнате {{ store.room.players.length }} из 2 игроков. Пока сетка доступна только для просмотра.
    </p>
    <p v-else :class="[s.message, store.messageTone === 'error' ? s.error : '']" role="status">
      {{ store.message }}
    </p>

    <div v-if="store.saveError" :class="s.recovery">
      <button type="button" :disabled="store.saving" @click="store.retrySave">Повторить сохранение</button>
      <button type="button" :disabled="store.saving" @click="reloadSaved">Загрузить сохранённую сетку</button>
    </div>
    <button v-if="store.status === 'error'" type="button" @click="loadGame">Повторить загрузку</button>

    <template v-if="store.game && store.status === 'ready'">
      <GameToolbar v-if="!store.room" />
      <SudokuGrid />
      <Keypad v-if="!store.room" />
    </template>
  </section>
</template>
