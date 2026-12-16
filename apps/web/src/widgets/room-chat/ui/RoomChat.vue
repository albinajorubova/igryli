<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import Button from "@/shared/ui/button/Button.vue";
import RoomMoves from "./RoomMoves.vue";
import s from "./RoomChat.module.scss";

const sheet = ref<HTMLDialogElement | null>(null);
const desktop = window.matchMedia("(min-width: 800px)");

function closeOnDesktop(): void {
  if (desktop.matches) sheet.value?.close();
}

onMounted(() => desktop.addEventListener("change", closeOnDesktop));
onUnmounted(() => desktop.removeEventListener("change", closeOnDesktop));
</script>

<template>
  <aside :class="s.sidebar" aria-labelledby="room-chat-title">
    <h2 id="room-chat-title" :class="s.title">Чат комнаты</h2>
    <RoomMoves />
  </aside>
  <div :class="s.mobile">
    <Button variant="secondary" aria-haspopup="dialog" @click="sheet?.showModal()">Чат</Button>
    <dialog ref="sheet" :class="s.sheet" aria-labelledby="room-chat-sheet-title" @click.self="sheet?.close()">
      <div :class="s.content">
        <header :class="s.header">
          <h2 id="room-chat-sheet-title" :class="s.title">Чат комнаты</h2>
          <Button variant="secondary" @click="sheet?.close()">Закрыть</Button>
        </header>
        <RoomMoves />
      </div>
    </dialog>
  </div>
</template>
