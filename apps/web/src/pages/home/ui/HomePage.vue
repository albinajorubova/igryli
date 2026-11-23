<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import type { Difficulty } from "@sudoku/shared";
import { gameApi, saveRoomCredential } from "@/entities/game";
import GameSettings from "@/features/start-game/ui/GameSettings.vue";
import s from "./HomePage.module.scss";

const router = useRouter();
const duoDifficulty = ref<Difficulty>("easy");
const roomId = ref("");
const inviteLink = ref("");
const creatingRoom = ref(false);
const roomError = ref("");

async function createRoom(): Promise<void> {
  creatingRoom.value = true;
  roomError.value = "";
  try {
    const created = await gameApi.createDuo(duoDifficulty.value);
    saveRoomCredential(created.snapshot.id, created.playerCredential);
    roomId.value = created.snapshot.id;
    inviteLink.value = `${window.location.origin}/game/${created.snapshot.id}#invite=${created.inviteToken}`;
  } catch {
    roomError.value = "Не удалось создать комнату. Попробуйте ещё раз.";
  } finally {
    creatingRoom.value = false;
  }
}
</script>

<template>
  <section :class="s.page">
    <div :class="s.lead">
      <p :class="s.kicker">Сетка 9×9</p>
      <h1 :class="s.title">Судоку</h1>
      <p :class="s.text">
        Выберите сложность и свой ритм. Цифры не должны повторяться в строке, столбце и квадрате 3×3.
      </p>
    </div>

    <div :class="s.modes" aria-label="Режим игры">
      <section :class="s.mode">
        <p :class="s.kicker">Доступно сейчас</p>
        <h2 :class="s.modeTitle">Один игрок</h2>
        <p :class="s.modeText">Решайте в своём темпе. Сложность зависит от числа открытых цифр, а не от времени решения.</p>
        <GameSettings />
      </section>
      <section :class="s.mode">
        <p :class="s.kicker">Комната по приглашению</p>
        <h2 :class="s.modeTitle">Два игрока</h2>
        <p :class="s.modeText">Пригласите друга в общую комнату. Пока сетка доступна только для просмотра.</p>
        <template v-if="roomId">
          <label :class="s.roomLabel" for="invite-link">Ссылка для друга</label>
          <input id="invite-link" :class="s.inviteLink" :value="inviteLink" readonly @focus="($event.target as HTMLInputElement).select()" />
          <button type="button" :class="s.roomButton" @click="router.push({ name: 'game', params: { id: roomId } })">Открыть комнату</button>
        </template>
        <template v-else>
          <label :class="s.roomLabel" for="room-difficulty">Сложность по числу открытых цифр</label>
          <select id="room-difficulty" v-model="duoDifficulty" :class="s.inviteLink">
            <option value="easy">Легко</option>
            <option value="medium">Средне</option>
            <option value="hard">Сложно</option>
          </select>
          <button type="button" :class="s.roomButton" :disabled="creatingRoom" @click="createRoom">
            {{ creatingRoom ? "Создаём комнату…" : "Создать комнату" }}
          </button>
        </template>
        <p v-if="roomError" role="alert" :class="s.roomError">{{ roomError }}</p>
      </section>
    </div>
  </section>
</template>
