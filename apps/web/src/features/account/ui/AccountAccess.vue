<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref } from "vue";
import { useAccount } from "../model/use-account";
import Button from "@/shared/ui/button/Button.vue";
import Dialog from "@/shared/ui/dialog/Dialog.vue";
import form from "@/shared/ui/dialog/DialogForm.module.scss";
import s from "./AccountAccess.module.scss";

const dialog = ref<InstanceType<typeof Dialog> | null>(null);
const emailInput = ref<HTMLInputElement | null>(null);
const codeInput = ref<HTMLInputElement | null>(null);
const profileSaved = ref(false);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const { account, token, email, sentTo, code, username, displayName, busy, error, status, changeEmail, requestCode, login, restore, save, logout } = useAccount();

onMounted(() => { if (token.value) void restore(); });
onUnmounted(() => clearTimeout(toastTimer));

async function saveProfile() {
  if (!await save() || !dialog.value) return;
  clearTimeout(toastTimer);
  profileSaved.value = false;
  await nextTick();
  dialog.value?.close();
  profileSaved.value = true;
  toastTimer = setTimeout(() => { profileSaved.value = false; }, 4000);
}

async function send() {
  await requestCode();
  await nextTick();
  if (!error.value) codeInput.value?.focus();
}

async function editEmail() {
  changeEmail();
  await nextTick();
  emailInput.value?.focus();
}

function openAccount() {
  dialog.value?.open();
  if (token.value) void restore();
}
</script>

<template>
  <div>
    <Button aria-haspopup="dialog" @click="openAccount">{{ token ? 'Аккаунт' : 'Войти в аккаунт' }}</Button>
    <Dialog ref="dialog" :title="token ? 'Аккаунт' : 'Войти в аккаунт'" :busy="busy">
      <form v-if="account" :class="form.form" @submit.prevent="saveProfile">
        <p>{{ account.email }}</p>
        <label for="account-username">Имя для приглашений</label>
        <input id="account-username" v-model="username" autocomplete="username" maxlength="24" required :disabled="busy" />
        <p>Латинские буквы, цифры и знак подчёркивания.</p>
        <label for="account-display-name">Отображаемое имя</label>
        <input id="account-display-name" v-model="displayName" autocomplete="nickname" maxlength="64" required :disabled="busy" />
        <div :class="form.actions">
          <Button type="submit" variant="primary" :disabled="busy">Сохранить</Button>
          <Button :disabled="busy" @click="logout">Выйти</Button>
        </div>
      </form>
      <div v-else-if="token" :class="form.form">
        <p v-if="busy" role="status">Загружаем профиль…</p>
        <Button v-else @click="restore">Повторить загрузку</Button>
      </div>
      <form v-else-if="sentTo" :class="form.form" @submit.prevent="login">
        <p role="status">Введите код для {{ sentTo }}.</p>
        <label for="account-code">Код из письма</label>
        <input id="account-code" ref="codeInput" v-model="code" inputmode="numeric" autocomplete="one-time-code"
          pattern="[0-9]{8}" maxlength="8" required :disabled="busy" />
        <div :class="form.actions">
          <Button type="submit" variant="primary" :disabled="busy">Войти</Button>
          <Button :disabled="busy" @click="send">Запросить новый код</Button>
          <Button variant="ghost" :disabled="busy" @click="editEmail">Изменить email</Button>
        </div>
      </form>
      <form v-else :class="form.form" @submit.prevent="send">
        <label for="account-email">Email</label>
        <input id="account-email" ref="emailInput" v-model="email" type="email" autocomplete="email" maxlength="254"
          required :disabled="busy" autofocus />
        <div :class="form.actions"><Button type="submit" variant="primary" :disabled="busy">Получить код</Button></div>
      </form>
      <div v-if="error || status || (busy && (!token || account))" :class="form.form">
        <p v-if="error" :class="form.error" role="alert">{{ error }}</p>
        <p v-else role="status">{{ busy ? 'Подождите…' : status }}</p>
      </div>
    </Dialog>
    <div role="status">
      <p v-if="profileSaved" :class="s.toast">Профиль сохранён</p>
    </div>
  </div>
</template>
