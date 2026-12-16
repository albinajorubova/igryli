<script setup lang="ts">
import AccountAccess from "@/features/account/ui/AccountAccess.vue";
import GameSettings from "@/features/start-game/ui/GameSettings.vue";
import JoinRoom from "@/features/join-room/ui/JoinRoom.vue";
import { RouterLink } from "vue-router";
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
      <AccountAccess />
    </div>

    <div :class="s.modes" aria-label="Режим игры">
      <section :class="s.mode">
        <p :class="s.kicker">Доступно сейчас</p>
        <h2 :class="s.modeTitle">Один игрок</h2>
        <p :class="s.modeText">Решайте в своём темпе. Сложность зависит от числа открытых цифр, а не от времени решения.</p>
        <GameSettings />
      </section>
      <section :class="s.mode">
        <p :class="s.kicker">Комната по приглашению</p>
        <h2 :class="s.modeTitle">Два игрока</h2>
        <p :class="s.modeText">Пригласите друга в общую комнату и решайте одну сетку вместе.</p>
        <RouterLink :class="s.rooms" to="/rooms">Комнаты</RouterLink>
        <JoinRoom />
      </section>
    </div>
  </section>
</template>
