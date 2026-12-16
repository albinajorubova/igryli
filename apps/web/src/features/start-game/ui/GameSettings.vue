<script setup lang="ts">
import { timeLimitSeconds } from "@sudoku/shared";
import { difficultyLabel, playModeLabel } from "@/entities/game";
import { useGameSettings, type RoomSettingsEditor } from "../model/use-game-settings";
import DifficultyPicker from "./DifficultyPicker.vue";
import Button from "@/shared/ui/button/Button.vue";
import s from "./GameSettings.module.scss";

const props = defineProps<{ room?: RoomSettingsEditor; disabled?: boolean }>();
const totalSteps = 3;
const { open, step, difficulty, mode, feedback, hints, error, submitting, dialog, trigger,
  modes, show, close, onDialogKeydown, submit } = useGameSettings(() => props.room);
</script>

<template>
  <div ref="trigger">
    <Button v-if="room" aria-haspopup="dialog" :disabled="disabled" @click="show">Настройки партии</Button>
    <button v-else type="button" :class="s.launch" aria-haspopup="dialog" @click="show">Новая игра <span aria-hidden="true">↗</span></button>
    <Teleport to="body">
      <div v-if="open" :class="s.backdrop" @click.self="close">
        <section ref="dialog" :class="s.dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1" @keydown="onDialogKeydown">
          <header :class="s.header">
            <div>
              <p :class="s.eyebrow">{{ room ? "Настройки партии" : "Новая партия" }} · {{ step + 1 }} / {{ totalSteps }}</p>
              <h2 id="settings-title">{{ ["Сложность", "Режим игры", "Помощь в игре"][step] }}</h2>
            </div>
            <button type="button" :class="s.close" aria-label="Закрыть настройки" :disabled="submitting" @click="close">×</button>
          </header>
          <div :class="s.progress" aria-hidden="true"><span v-for="index in totalSteps" :key="index" :data-active="index <= step + 1" /></div>

          <div v-if="step === 0" :class="s.content">
            <p :class="s.note">Уровни основаны на числе открытых цифр, а не на времени решения.</p>
            <DifficultyPicker v-model="difficulty" />
          </div>
          <div v-else-if="step === 1" :class="s.content">
            <p :class="s.note">Выберите, что будет ограничивать партию.</p>
            <button v-for="option in modes" :key="option.value" type="button" :class="s.option" :data-active="mode === option.value" :aria-pressed="mode === option.value" @click="mode = option.value">
              <strong>{{ option.title }}</strong><span>{{ option.detail }}</span>
            </button>
            <p v-if="mode === 'timed'" :class="s.limit">Лимит для этой сетки: {{ timeLimitSeconds(difficulty) / 60 }} мин. Ориентир рассчитан по числу пустых клеток и плотности подсказок.</p>
          </div>
          <div v-else :class="s.content">
            <p v-if="mode === 'lives'" :class="s.note">В режиме на жизни ошибки показываются сразу. После третьей ошибки {{ room ? "общая партия останавливается" : "можно сбросить сетку" }}.</p>
            <template v-else>
              <p :class="s.note">Дополнительная проверка не меняет выбранный режим.</p>
              <label :class="s.choice"><input v-model="feedback" type="radio" value="off" name="feedback" /> Без подсветки ответов</label>
              <label :class="s.choice"><input v-model="feedback" type="radio" value="check" name="feedback" /> Подсвечивать после «Проверить»</label>
              <label v-if="feedback === 'check'" :class="s.choice"><input v-model="hints" type="checkbox" /> Показать верные и неверные клетки</label>
            </template>
            <div :class="s.summary"><span>Сложность</span><strong>{{ difficultyLabel(difficulty) }}</strong><span>Режим</span><strong>{{ playModeLabel(mode) }}</strong></div>
          </div>

          <footer :class="s.footer">
            <Button v-if="step > 0" variant="ghost" :disabled="submitting" @click="step--">Назад</Button>
            <Button v-if="step < totalSteps - 1" variant="primary" @click="step++">Далее</Button>
            <Button v-else variant="primary" :disabled="submitting" @click="submit">{{ room ? (submitting ? "Сохраняем…" : "Сохранить") : (submitting ? "Собираем сетку…" : "Начать игру") }}</Button>
          </footer>
          <p v-if="error" role="alert" :class="s.error">{{ error }}</p>
        </section>
      </div>
    </Teleport>
  </div>
</template>
