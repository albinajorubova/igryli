<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { timeLimitSeconds, type Difficulty } from "@sudoku/shared";
import { useGameStore, type FeedbackMode, type GameMode } from "@/entities/game";
import DifficultyPicker from "./DifficultyPicker.vue";
import Button from "@/shared/ui/button/Button.vue";
import styles from "./GameSettings.module.scss";

const router = useRouter();
const store = useGameStore();
const open = ref(false);
const step = ref(0);
const difficulty = ref<Difficulty>("easy");
const mode = ref<GameMode>("relaxed");
const feedback = ref<FeedbackMode>("off");
const hints = ref(false);
const error = ref("");
const dialog = ref<HTMLElement | null>(null);
const trigger = ref<HTMLElement | null>(null);

const modes: { value: GameMode; title: string; detail: string }[] = [
  { value: "relaxed", title: "По вайбу", detail: "Играйте без ограничений. Время просто показывает длительность партии." },
  { value: "timed", title: "На время", detail: "Решите сетку до конца таймера. Лимит зависит от сложности." },
  { value: "lives", title: "На жизни", detail: "Три ошибки — и игра останавливается. Неверные клетки видны сразу." },
];

function close(): void {
  if (store.status === "loading") return;
  open.value = false;
  void nextTick(() => trigger.value?.focus());
}

function onDialogKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") close();
  if (event.key !== "Tab" || !dialog.value) return;
  const focusables = Array.from(dialog.value.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)"));
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
}

async function startGame(): Promise<void> {
  error.value = "";
  try {
    const id = await store.start(difficulty.value, mode.value, mode.value === "lives" ? "always" : feedback.value, hints.value);
    open.value = false;
    await router.push({ name: "game", params: { id } });
  } catch {
    error.value = "Не удалось создать игру. Проверьте, что API запущен.";
  }
}

watch(open, async (value) => {
  document.body.style.overflow = value ? "hidden" : "";
  if (value) {
    step.value = 0;
    error.value = "";
    await nextTick();
    dialog.value?.focus();
  }
});
onUnmounted(() => { document.body.style.overflow = ""; });
</script>

<template>
  <div>
    <button ref="trigger" type="button" :class="styles.launch" @click="open = true">Новая игра <span aria-hidden="true">↗</span></button>
    <Teleport to="body">
      <div v-if="open" :class="styles.backdrop" @click.self="close">
        <section ref="dialog" :class="styles.dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1" @keydown="onDialogKeydown">
          <header :class="styles.header">
            <div>
              <p :class="styles.eyebrow">Новая партия · {{ step + 1 }} / 3</p>
              <h2 id="settings-title">{{ ["Сложность", "Режим игры", "Помощь в игре"][step] }}</h2>
            </div>
            <button type="button" :class="styles.close" aria-label="Закрыть настройки" @click="close">×</button>
          </header>
          <div :class="styles.progress" aria-hidden="true"><span v-for="index in 3" :key="index" :data-active="index <= step + 1" /></div>

          <div v-if="step === 0" :class="styles.content">
            <p :class="styles.note">Чем меньше открытых цифр, тем больше поиска.</p>
            <DifficultyPicker v-model="difficulty" />
          </div>
          <div v-else-if="step === 1" :class="styles.content">
            <p :class="styles.note">Выберите, что будет ограничивать партию.</p>
            <button v-for="option in modes" :key="option.value" type="button" :class="styles.option" :data-active="mode === option.value" :aria-pressed="mode === option.value" @click="mode = option.value">
              <strong>{{ option.title }}</strong><span>{{ option.detail }}</span>
            </button>
            <p v-if="mode === 'timed'" :class="styles.limit">Лимит для этой сетки: {{ timeLimitSeconds(difficulty) / 60 }} мин. Ориентир рассчитан по числу пустых клеток и плотности подсказок.</p>
          </div>
          <div v-else :class="styles.content">
            <p v-if="mode === 'lives'" :class="styles.note">В режиме на жизни ошибки показываются сразу. После третьей ошибки можно сбросить сетку.</p>
            <template v-else>
              <p :class="styles.note">Дополнительная проверка не меняет выбранный режим.</p>
              <label :class="styles.choice"><input v-model="feedback" type="radio" value="off" name="feedback" /> Без подсветки ответов</label>
              <label :class="styles.choice"><input v-model="feedback" type="radio" value="check" name="feedback" /> Подсвечивать после «Проверить»</label>
              <label v-if="feedback === 'check'" :class="styles.choice"><input v-model="hints" type="checkbox" /> Показать верные и неверные клетки</label>
            </template>
            <div :class="styles.summary"><span>Сложность</span><strong>{{ { easy: "Легко", medium: "Средне", hard: "Сложно" }[difficulty] }}</strong><span>Режим</span><strong>{{ modes.find((item) => item.value === mode)?.title }}</strong></div>
          </div>

          <footer :class="styles.footer">
            <Button v-if="step > 0" variant="ghost" @click="step--">Назад</Button>
            <Button v-if="step < 2" variant="primary" @click="step++">Далее</Button>
            <Button v-else variant="primary" :disabled="store.status === 'loading'" @click="startGame">{{ store.status === "loading" ? "Собираем сетку…" : "Начать игру" }}</Button>
          </footer>
          <p v-if="error" role="alert" :class="styles.error">{{ error }}</p>
        </section>
      </div>
    </Teleport>
  </div>
</template>
