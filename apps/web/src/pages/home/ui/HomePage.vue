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

    <div :class="styles.modes" aria-label="Режим игры">
      <section :class="styles.mode">
        <p :class="styles.kicker">Доступно сейчас</p>
        <h2 :class="styles.modeTitle">Один игрок</h2>
        <p :class="styles.modeText">Решайте в своём темпе. Сложность зависит от числа открытых цифр, а не от времени решения.</p>
        <GameSettings />
      </section>
      <section :class="[styles.mode, styles.unavailable]">
        <p :class="styles.kicker">Скоро</p>
        <h2 :class="styles.modeTitle">Два игрока</h2>
        <p :class="styles.modeText">Одна общая сетка для вас и приглашённого друга.</p>
        <button type="button" :class="styles.unavailableButton" disabled>Пока недоступно</button>
      </section>
    </div>
  </section>
</template>
