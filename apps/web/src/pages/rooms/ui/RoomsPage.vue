<script setup lang="ts">
import { onMounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import type { AccountGame } from "@sudoku/shared";
import { accountApi } from "@/entities/account/api/account";
import { difficultyLabel, useGameStore } from "@/entities/game";
import { readAccountToken } from "@/shared/api/account-session";
import Button from "@/shared/ui/button/Button.vue";
import s from "./RoomsPage.module.scss";

const router = useRouter();
const store = useGameStore();
const token = readAccountToken();
const games = ref<AccountGame[]>([]);
const loading = ref(!!token);
const creating = ref(false);
const listError = ref("");
const createError = ref("");

async function fetchGames() {
  if (!token) return;
  loading.value = true;
  listError.value = "";
  try { games.value = await accountApi.games(token); }
  catch { listError.value = "Не удалось загрузить партии. Проверьте вход в аккаунт."; }
  finally { loading.value = false; }
}

onMounted(() => { void fetchGames(); });

async function create() {
  if (creating.value) return;
  creating.value = true;
  createError.value = "";
  try { await router.push({ name: "game", params: { id: await store.createLobby() } }); }
  catch { createError.value = "Не удалось создать комнату. Проверьте соединение и вход в аккаунт."; }
  finally { creating.value = false; }
}
</script>

<template>
  <section :class="s.page">
    <RouterLink to="/">На главную</RouterLink>
    <h1>Комнаты</h1>
    <div><Button variant="primary" :disabled="creating" @click="create">Создать комнату</Button></div>
    <p v-if="createError" role="alert">{{ createError }}</p>
    <h2>Мои партии</h2>
    <p v-if="!token">Войдите в аккаунт на главной, чтобы увидеть свои партии.</p>
    <p v-else-if="loading" role="status">Загружаем партии…</p>
    <div v-else-if="listError"><p role="alert">{{ listError }}</p><Button @click="fetchGames">Повторить загрузку</Button></div>
    <p v-else-if="!games.length">Сохранённых партий пока нет.</p>
    <ul v-else :class="s.list">
      <li v-for="game in games" :key="game.id" :class="s.row">
        <span>{{ game.roomId ? 'Вдвоём' : 'Один игрок' }} · {{ difficultyLabel(game.difficulty) }} · {{ new Date(game.createdAt).toLocaleDateString('ru-RU') }}</span>
        <RouterLink :to="{ name: 'game', params: { id: game.isComplete ? game.id : game.roomId ?? game.id }, query: game.isComplete ? { history: '1' } : {} }">
          {{ game.isComplete ? 'Посмотреть результат' : 'Продолжить' }}
        </RouterLink>
      </li>
    </ul>
  </section>
</template>
