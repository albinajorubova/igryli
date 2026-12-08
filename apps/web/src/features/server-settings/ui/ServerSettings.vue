<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { useGameStore } from "@/entities/game";
import { checkApiHealth, currentApiOrigin, defaultApiURL, hasCustomApiOrigin, saveServerAddress } from "@/shared/api/http";
import { parseServerAddress } from "@/shared/api/server-settings";
import Button from "@/shared/ui/button/Button.vue";
import Dialog from "@/shared/ui/dialog/Dialog.vue";
import s from "@/shared/ui/dialog/DialogForm.module.scss";

const dialog = ref<InstanceType<typeof Dialog> | null>(null);
const address = ref(currentApiOrigin);
const busy = ref(false);
const message = ref("");
const route = useRoute();
const store = useGameStore();
const savingGame = computed(() => route.name === "game" &&
  (store.saving || store.saveError || store.checking || store.resetting || store.roomPending));

function open(): void {
  address.value = currentApiOrigin;
  message.value = "";
  dialog.value?.open();
}

async function save(useDefault = false): Promise<void> {
  if (busy.value || savingGame.value) return;
  const next = useDefault ? defaultApiURL : parseServerAddress(address.value);
  if (!next) {
    message.value = "Введите HTTPS-адрес сервера без пути.";
    return;
  }
  busy.value = true;
  message.value = "";
  try {
    try {
      await checkApiHealth(next);
    } catch {
      message.value = "Сервер Sudoku не ответил. Проверьте адрес и убедитесь, что браузеру разрешён доступ.";
      return;
    }
    if (savingGame.value) return;
    try {
      saveServerAddress(useDefault ? null : next);
    } catch {
      message.value = "Не удалось сохранить адрес в браузере.";
      return;
    }
    window.location.replace("/");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button type="button" class="brand-settings" aria-label="Настройки" aria-haspopup="dialog" title="Настройки" @click="open">⚙︎</button>
  <Dialog ref="dialog" title="Настройки" :busy="busy">
    <form :class="s.form" @submit.prevent="save()">
      <label for="api-address">Адрес сервера</label>
      <input id="api-address" v-model="address" type="url" autocomplete="off" spellcheck="false"
        placeholder="https://example.trycloudflare.com" :disabled="busy" autofocus @input="message = ''" />
      <p>Вставьте HTTPS-адрес туннеля. Для входа в комнату используйте отдельное приглашение.</p>
      <p v-if="message" :class="s.error" role="alert">{{ message }}</p>
      <p v-if="savingGame" role="status">Завершите сохранение текущего хода перед сменой сервера.</p>
      <div :class="s.actions">
        <Button type="submit" variant="primary" :disabled="busy || savingGame">{{ busy ? "Проверяем сервер…" : "Проверить и сохранить" }}</Button>
        <Button v-if="hasCustomApiOrigin" :disabled="busy || savingGame" @click="save(true)">Вернуть исходный адрес</Button>
      </div>
    </form>
  </Dialog>
</template>
