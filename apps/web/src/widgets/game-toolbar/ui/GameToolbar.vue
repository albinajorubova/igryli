<script setup lang="ts">
import { MAX_LIVES } from "@sudoku/shared";
import { difficultyLabel, playModeLabel, gameTimeLabel, useGameStore } from "@/entities/game";
import Button from "@/shared/ui/button/Button.vue";
import s from "./GameToolbar.module.scss";

const store = useGameStore();

</script>

<template>
  <div :class="s.bar">
    <p :class="s.meta">{{ store.game ? difficultyLabel(store.game.difficulty) : "" }} · {{ playModeLabel(store.playMode) }}</p>
    <Button v-if="!store.room" variant="ghost" :disabled="store.saveError || store.checking || store.resetting || !store.game" @click="store.reset">Сбросить</Button>
    <Button variant="primary" :disabled="!store.canEdit" @click="store.check">Проверить</Button>
  </div>
  <p v-if="store.game" :class="[s.timer, store.timeExpired ? s.lives : '']">{{ gameTimeLabel(store.playMode, store.elapsedSeconds, store.remainingSeconds) }}</p>
  <p v-if="store.playMode === 'lives'" :class="s.lives">Жизни: {{ store.lives }} из {{ MAX_LIVES }}</p>
</template>
