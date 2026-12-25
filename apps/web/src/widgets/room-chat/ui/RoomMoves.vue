<script setup lang="ts">
import { useGameStore } from "@/entities/game";
import s from "./RoomChat.module.scss";

const store = useGameStore();
</script>

<template>
  <div :class="s.feed" role="region" aria-label="Последние ходы" tabindex="0">
    <p v-if="!store.roomMoves.length" :class="s.meta">Здесь появятся ходы этой комнаты.</p>
    <ul v-else :class="s.moves">
      <li v-for="move in store.roomMoves" :key="`${move.gameId}:${move.revision}`" :class="s.move">
        <strong>{{ move.actorSeat === store.room?.selfSeat ? 'Вы' : 'Друг' }} · {{ move.value ? `Цифра ${move.value}` : 'Клетка очищена' }}</strong>
        <span :class="s.meta">Строка {{ move.row + 1 }}, столбец {{ move.col + 1 }}</span>
        <span v-if="move.gameId !== store.room?.id" :class="s.meta">Другая партия комнаты</span>
      </li>
    </ul>
  </div>
</template>
