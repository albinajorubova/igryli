<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import type { GameSettings, RoomLobby, RoomLobbyAction } from "@sudoku/shared";
import { difficultyLabel, gameApi, playModeLabel, roomAccessToken, roomInviteLink } from "@/entities/game";
import Button from "@/shared/ui/button/Button.vue";
import GameSettingsWizard from "@/features/start-game/ui/GameSettings.vue";
import s from "@/shared/ui/dialog/DialogForm.module.scss";

const props = defineProps<{ initial: RoomLobby }>();
const emit = defineEmits<{ started: [] }>();
const state = ref(props.initial);
const busy = ref(false);
const error = ref("");
const refreshFailed = ref(false);
const copyStatus = ref("");
const inviteField = ref<HTMLInputElement | null>(null);
const invite = computed(() => state.value.selfSeat === 1 && state.value.players.length === 1 ? roomInviteLink(state.value.id) : null);
let polling: ReturnType<typeof setInterval> | undefined;
let requestVersion = 0;
let refreshing = false;
let stopped = false;

function show(lobby: RoomLobby) {
  refreshFailed.value = false;
  state.value = lobby;
  if (lobby.gameId) {
    stopped = true;
    clearInterval(polling);
    emit("started");
  }
}

async function refresh() {
  if (stopped || busy.value || refreshing) return;
  refreshing = true;
  const version = requestVersion;
  try {
    const lobby = await gameApi.lobby(state.value.id, roomAccessToken(state.value.id));
    if (!stopped && version === requestVersion) show(lobby);
  } catch {
    if (!stopped && version === requestVersion) refreshFailed.value = true;
  } finally { refreshing = false; }
}

onMounted(() => {
  // shortcut: the lobby polls while open, use the room stream if presence needs faster updates.
  polling = setInterval(() => void refresh(), 2500);
});
onUnmounted(() => { stopped = true; clearInterval(polling); });

async function act(action: RoomLobbyAction) {
  if (busy.value) return;
  const credential = roomAccessToken(state.value.id);
  if (!credential) return;
  busy.value = true;
  requestVersion++;
  error.value = "";
  try {
    const next = await gameApi.lobbyAction(state.value.id, credential, action);
    if (stopped) return;
    show(next);
    return true;
  } catch {
    if (!stopped) error.value = "Не удалось применить действие. Проверьте актуальные условия комнаты.";
  } finally {
    busy.value = false;
    if (error.value) void refresh();
  }
}

function save(settings: GameSettings, revision: number) {
  return act({ type: "settings", revision, settings });
}

async function copy() {
  if (!invite.value) return;
  try {
    await navigator.clipboard.writeText(invite.value);
    copyStatus.value = "Ссылка скопирована.";
  } catch {
    inviteField.value?.select();
    copyStatus.value = "Скопируйте выделенную ссылку.";
  }
}
</script>

<template>
  <section :class="s.form">
    <p>Участники: {{ state.players.length }} из 2</p>
    <p>{{ difficultyLabel(state.settings.difficulty) }} · {{ playModeLabel(state.settings.playMode) }}
      · {{ state.settings.feedbackMode === 'off' ? 'Без проверки' : state.settings.feedbackMode === 'check' ? 'Проверка по кнопке' : 'Проверка каждого хода' }}</p>
    <p role="status">Готовы: {{ state.readySeats.length }} из 2</p>
    <template v-if="invite">
      <label for="lobby-invite">Ссылка для друга</label>
      <input id="lobby-invite" ref="inviteField" :value="invite" readonly @focus="inviteField?.select()" />
      <div><Button @click="copy">Копировать ссылку</Button></div>
      <p v-if="copyStatus" role="status">{{ copyStatus }}</p>
    </template>
    <div :class="s.actions">
      <GameSettingsWizard v-if="state.selfSeat === 1" :disabled="busy"
        :room="{ settings: state.settings, revision: state.settingsRevision, save }" />
      <Button :disabled="busy" @click="act({ type: 'ready', revision: state.settingsRevision, ready: !state.readySeats.includes(state.selfSeat) })">
        {{ state.readySeats.includes(state.selfSeat) ? 'Снять готовность' : 'Готов' }}
      </Button>
      <Button v-if="state.selfSeat === 1" variant="primary" :disabled="busy || state.readySeats.length !== 2"
        @click="act({ type: 'start', revision: state.settingsRevision })">Начать</Button>
    </div>
    <p v-if="refreshFailed" :class="s.error" role="alert">Не удалось обновить комнату. Пробуем снова.</p>
    <p v-if="error" :class="s.error" role="alert">{{ error }}</p>
  </section>
</template>
