<script setup lang="ts">
import GameSettings from "@/features/start-game/ui/GameSettings.vue";
import s from "./HomePage.module.scss";
</script>

<template>
  <section :class="s.page">
    <div :class="s.lead">
      <p :class="s.kicker">Сетка 9×9</p>
      <h1 :class="s.title">Судоку</h1>
      <p :class="s.text">
        Выберите сложность и свой ритм. Цифры не должны повторяться в строке, столбце и квадрате 3×3.
      </p>
    </div>

    <div :class="s.modes" aria-label="Режим игры">
      <section :class="s.mode">
        <p :class="s.kicker">Доступно сейчас</p>
        <h2 :class="s.modeTitle">Один игрок</h2>
        <p :class="s.modeText">Решайте в своём темпе. Сложность зависит от числа открытых цифр, а не от времени решения.</p>
        <GameSettings />
      </section>
      <section :class="[s.mode, s.unavailable]">
        <p :class="s.kicker">Скоро</p>
        <h2 :class="s.modeTitle">Два игрока</h2>
        <p :class="s.modeText">Одна общая сетка для вас и приглашённого друга.</p>
        <button type="button" :class="s.unavailableButton" disabled>Пока недоступно</button>
      </section>
    </div>
  </section>
</template>
