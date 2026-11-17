<script setup lang="ts">
import styles from "./Button.module.scss";

withDefaults(
  defineProps<{
    variant?: "primary" | "secondary" | "ghost";
    type?: "button" | "submit";
    disabled?: boolean;
  }>(),
  {
    variant: "secondary",
    type: "button",
    disabled: false,
  },
);

const emit = defineEmits<{
  click: [];
}>();
</script>

<template>
  <button
    :type="type"
    :class="[styles.button, styles[variant]]"
    :disabled="disabled"
    @click="emit('click')"
  >
    <slot />
  </button>
</template>
