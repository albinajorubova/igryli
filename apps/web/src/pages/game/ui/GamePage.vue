<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { roomInviteLink } from "@/entities/game";
import AccountAccess from "@/features/account/ui/AccountAccess.vue";
import RoomLobby from "@/features/room-lobby/ui/RoomLobby.vue";
import { useGamePage } from "../model/use-game-page";
import GameToolbar from "@/widgets/game-toolbar/ui/GameToolbar.vue";
import Keypad from "@/widgets/keypad/ui/Keypad.vue";
import RoomChat from "@/widgets/room-chat/ui/RoomChat.vue";
import SudokuGrid from "@/widgets/sudoku-grid/ui/SudokuGrid.vue";
import Button from "@/shared/ui/button/Button.vue";
import s from "./GamePage.module.scss";

const { store, loadGame, reloadSaved, replayGame, replaying, replayError } = useGamePage();
const route = useRoute();
const inviteLink = computed(() => store.room?.selfSeat === 1 && !store.room.isComplete && store.room.players.length === 1
  ? roomInviteLink(store.room.roomId ?? store.room.id) : null);
const inviteInput = ref<HTMLInputElement | null>(null);
const copyStatus = ref("");
const showRoomChat = computed(() => store.room && store.roomConnection !== "unauthorized" && store.roomConnection !== "missing");

async function copyInvite(): Promise<void> {
  if (!inviteLink.value) return;
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    copyStatus.value = "Ссылка скопирована.";
  } catch {
    inviteInput.value?.select();
    copyStatus.value = "Не удалось скопировать автоматически. Выделите ссылку в поле.";
  }
}
</script>

<template>
  <section :class="s.page">
    <div :class="s.top">
      <RouterLink :class="s.back" to="/">Назад</RouterLink>
      <h1 :class="s.title">{{ store.room || store.lobby ? "Комната" : "Игра" }}</h1>
    </div>

    <p v-if="store.status === 'loading'" :class="s.message">Загрузка игры…</p>
    <p v-else-if="store.game?.isComplete && store.roomConnection !== 'unauthorized' && store.roomConnection !== 'missing'" :class="s.done">Сетка решена.</p>
    <p v-else-if="store.room" :class="[s.message, store.messageTone === 'error' || store.timeExpired || store.playMode === 'lives' && store.lives === 0 ? s.error : '']" role="status">
      {{ store.roomConnection === 'ready' ? 'Подключено' : store.roomConnection === 'disconnected' ? 'Нет соединения' : store.roomConnection === 'unauthorized' ? 'Нет доступа' : store.roomConnection === 'missing' ? 'Комната недоступна' : 'Синхронизация…' }}
      · Игроков: {{ store.room.players.length }} из 2. {{ store.timeExpired ? "Время комнаты вышло." : store.playMode === "lives" && store.lives === 0 ? "Жизни закончились." : store.message }}
    </p>
    <p v-else :class="[s.message, store.messageTone === 'error' ? s.error : '']" role="status">
      {{ store.message }}
    </p>

    <div v-if="inviteLink" :class="s.invite">
      <label for="room-invite">Ссылка для друга</label>
      <div :class="s.inviteControls">
        <input id="room-invite" ref="inviteInput" :value="inviteLink" readonly @focus="($event.target as HTMLInputElement).select()" />
        <button type="button" @click="copyInvite">Копировать</button>
      </div>
      <p role="status">{{ copyStatus || 'Отправьте ссылку другу, чтобы он занял второе место.' }}</p>
    </div>

    <div v-if="store.saveError" :class="s.recovery">
      <button v-if="!store.saveConflict" type="button" :disabled="store.saving" @click="store.retrySave">Повторить сохранение</button>
      <button type="button" :disabled="store.saving" @click="reloadSaved">Загрузить сохранённую сетку</button>
    </div>
    <p v-if="store.roomConnection === 'unauthorized' || store.roomConnection === 'missing'" :class="s.recovery">
      <RouterLink to="/">Перейти на главную</RouterLink>
    </p>
    <button v-if="store.status === 'error'" type="button" @click="loadGame">Повторить загрузку</button>

    <RoomLobby v-if="store.lobby" :key="store.lobby.id" :initial="store.lobby" @started="loadGame" />
    <template v-if="store.game && store.status === 'ready'">
      <AccountAccess :key="store.game.id" />
      <div :class="[s.play, showRoomChat && s.withChat]">
        <div :class="s.controls">
          <GameToolbar />
          <SudokuGrid />
          <Keypad v-if="!store.game.isComplete" />
          <template v-else-if="route.query.history !== '1' && store.roomConnection !== 'unauthorized' && store.roomConnection !== 'missing'">
            <div><Button variant="primary" :disabled="replaying" @click="replayGame">{{ replaying ? 'Создаём партию…' : 'Повторить' }}</Button></div>
            <p v-if="replayError" :class="s.error" role="alert">{{ replayError }}</p>
          </template>
        </div>
        <RoomChat v-if="showRoomChat" :key="store.room?.roomId ?? store.game.id" />
      </div>
    </template>
  </section>
</template>
