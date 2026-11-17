<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
</script>

<template>
  <div class="layout">
    <header class="brand">
      <RouterLink to="/">Sudoku</RouterLink>
      <span>Vue · Fastify</span>
    </header>
    <RouterView />
  </div>
</template>
