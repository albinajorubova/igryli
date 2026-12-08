<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { parseRoomInvite } from "../model/invite-link";
import Button from "@/shared/ui/button/Button.vue";
import Dialog from "@/shared/ui/dialog/Dialog.vue";
import s from "@/shared/ui/dialog/DialogForm.module.scss";

const dialog = ref<InstanceType<typeof Dialog> | null>(null);
const invite = ref("");
const error = ref("");
const router = useRouter();

function open(): void {
  invite.value = "";
  error.value = "";
  dialog.value?.open();
}

function join(): void {
  const parsed = parseRoomInvite(invite.value);
  if (!parsed) {
    error.value = "Вставьте полную ссылку-приглашение.";
    return;
  }
  dialog.value?.close();
  void router.push({ name: "game", params: { id: parsed.id }, hash: "#invite=" + parsed.token });
}
</script>

<template>
  <Button aria-haspopup="dialog" @click="open">Присоединиться к игре</Button>
  <Dialog ref="dialog" title="Присоединиться к игре">
    <form :class="s.form" @submit.prevent="join">
      <label for="room-invite-link">Ссылка-приглашение</label>
      <input id="room-invite-link" v-model="invite" type="text" inputmode="url" autocomplete="off" spellcheck="false"
        autofocus @input="error = ''" />
      <p v-if="error" :class="s.error" role="alert">{{ error }}</p>
      <div :class="s.actions"><Button type="submit" variant="primary">Присоединиться</Button></div>
    </form>
  </Dialog>
</template>
