<script setup lang="ts">
import { ref, useId } from "vue";
import s from "./Dialog.module.scss";

const props = defineProps<{ title: string; busy?: boolean }>();
const dialog = ref<HTMLDialogElement | null>(null);
const titleId = useId();

function open(): void {
  dialog.value?.showModal();
}

function close(): void {
  if (!props.busy) dialog.value?.close();
}

function cancel(event: Event): void {
  if (props.busy) event.preventDefault();
}

defineExpose({ open, close });
</script>

<template>
  <dialog ref="dialog" :class="s.dialog" :aria-labelledby="titleId" @cancel="cancel">
    <header :class="s.header">
      <h2 :id="titleId">{{ title }}</h2>
      <button type="button" :class="s.close" aria-label="Закрыть" :disabled="busy" @click="close">×</button>
    </header>
    <slot />
  </dialog>
</template>
