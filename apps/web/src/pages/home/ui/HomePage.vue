<script setup lang="ts">
import GameSettings from "@/features/start-game/ui/GameSettings.vue";
import styles from "./HomePage.module.scss";
</script>

<template>
  <section :class="styles.page">
    <div :class="styles.lead">
      <p :class="styles.kicker">Сетка 9×9</p>
      <h1 :class="styles.title">Судоку</h1>
      <p :class="styles.text">
        Выберите сложность и свой ритм. Цифры не должны повторяться в строке, столбце и квадрате 3×3.
      </p>
    </div>

    <GameSettings />
  </section>
</template>
