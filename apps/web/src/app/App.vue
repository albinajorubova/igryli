<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
import ServerSettings from "@/features/server-settings/ui/ServerSettings.vue";
</script>

<template>
  <div class="layout">
    <header class="brand">
      <RouterLink to="/">Sudoku</RouterLink>
      <ServerSettings />
    </header>
    <RouterView />
  </div>
</template>
