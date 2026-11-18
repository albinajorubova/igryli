<script setup lang="ts">
import { difficultyLabel, gameModeLabel, gameTimeLabel, useGameStore } from "@/entities/game";
import Button from "@/shared/ui/button/Button.vue";
import styles from "./GameToolbar.module.scss";

const store = useGameStore();

</script>

<template>
  <div :class="styles.bar">
    <p :class="styles.meta">{{ store.game ? difficultyLabel(store.game.difficulty) : "" }} · {{ gameModeLabel(store.gameMode) }}</p>
    <Button variant="ghost" :disabled="store.saveError || store.checking || store.resetting || !store.game" @click="store.reset">Сбросить</Button>
    <Button variant="primary" :disabled="!store.canEdit" @click="store.check">Проверить</Button>
  </div>
  <p v-if="store.game" :class="[styles.timer, store.timeExpired ? styles.lives : '']">{{ gameTimeLabel(store.gameMode, store.elapsedSeconds, store.remainingSeconds) }}</p>
  <p v-if="store.gameMode === 'lives'" :class="styles.lives">Жизни: {{ store.lives }} из 3</p>
</template>
