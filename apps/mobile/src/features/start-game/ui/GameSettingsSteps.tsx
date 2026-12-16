import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DIFFICULTIES, GIVEN_COUNTS, gameSettingsSchema, timeLimitSeconds, type GameSettings, type PlayMode } from "@sudoku/shared";
import { colors } from "../../../shared/ui/theme";

const difficultyLabels = { easy: "Легко", medium: "Средне", hard: "Сложно" };
const modeOptions: { value: PlayMode; title: string; detail: string }[] = [
  { value: "relaxed", title: "Без ограничений", detail: "Играйте в своём темпе. Время просто показывается на экране." },
  { value: "timed", title: "На время", detail: "Успейте решить сетку до конца таймера." },
  { value: "lives", title: "На жизни", detail: "Три ошибки остановят игру. Неверные цифры видны сразу." },
];

export function GameSettingsSteps({ draft, onChange, onClose, onSubmit, busy, error, room = false }: {
  draft: GameSettings; onChange: (draft: GameSettings) => void; onClose: () => void;
  onSubmit: (settings: GameSettings) => void; busy: boolean; error?: string; room?: boolean;
}) {
  const [step, setStep] = useState(0);
  const { difficulty, playMode, hints } = draft;
  const feedback = draft.feedbackMode === "always" ? "off" : draft.feedbackMode;

  function submit() {
    onSubmit(gameSettingsSchema.parse({
      difficulty, playMode, feedbackMode: playMode === "lives" ? "always" : feedback,
      hints: playMode !== "lives" && feedback === "check" && hints,
    }));
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.kicker}>{room ? "НАСТРОЙКИ ПАРТИИ" : "ОДИН ИГРОК"} · {step + 1} / 3</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Закрыть настройки" disabled={busy} onPress={onClose}>
          <Text style={styles.close}>×</Text>
        </Pressable>
      </View>
      <View style={styles.progress}>
        {[0, 1, 2].map((index) => <View key={index} style={[styles.progressPart, index <= step && styles.progressActive]} />)}
      </View>
      <Text accessibilityRole="header" style={styles.cardTitle}>{["Сложность", "Режим игры", "Помощь в игре"][step]}</Text>
      {step === 0 && (
        <>
          <Text style={styles.cardText}>Уровни основаны на числе открытых цифр, а не на времени решения.</Text>
          {DIFFICULTIES.map((value) => (
            <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: difficulty === value }}
              onPress={() => onChange({ ...draft, difficulty: value })} style={[styles.option, difficulty === value && styles.optionSelected]}>
              <Text style={styles.optionTitle}>{difficultyLabels[value]}</Text>
              <Text style={styles.cardText}>{GIVEN_COUNTS[value]} открытых цифр</Text>
            </Pressable>
          ))}
        </>
      )}
      {step === 1 && (
        <>
          {modeOptions.map((option) => (
            <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected: playMode === option.value }}
              onPress={() => onChange({ ...draft, playMode: option.value })} style={[styles.option, playMode === option.value && styles.optionSelected]}>
              <Text style={styles.optionTitle}>{option.title}</Text>
              <Text style={styles.cardText}>{option.detail}</Text>
            </Pressable>
          ))}
          {playMode === "timed" && <Text style={styles.cardText}>Лимит этой сетки: {timeLimitSeconds(difficulty) / 60} мин.</Text>}
        </>
      )}
      {step === 2 && (
        <>
          {playMode === "lives"
            ? <Text style={styles.cardText}>Ошибки показываются сразу. После третьей ошибки {room ? "общая партия остановится" : "можно сбросить сетку"}.</Text>
            : <>
              <Text style={styles.cardText}>Дополнительная проверка не меняет выбранный режим.</Text>
              {(["off", "check"] as const).map((value) => (
                <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: feedback === value }} disabled={busy}
                  onPress={() => onChange({ ...draft, feedbackMode: value, hints: value === "check" && hints })}
                  style={[styles.option, feedback === value && styles.optionSelected]}>
                  <Text style={styles.optionTitle}>{value === "off" ? "Без подсветки ответов" : "Подсвечивать после проверки"}</Text>
                </Pressable>
              ))}
              {feedback === "check" && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: hints }} disabled={busy}
                onPress={() => onChange({ ...draft, hints: !hints })} style={[styles.option, hints && styles.optionSelected]}>
                <Text style={styles.optionTitle}>{hints ? "☑" : "□"} Показать верные и неверные клетки</Text>
              </Pressable>}
            </>}
          <Text style={styles.cardText}>{difficultyLabels[difficulty]} · {modeOptions.find((option) => option.value === playMode)?.title}</Text>
        </>
      )}
      <View style={styles.actions}>
        {step > 0 && <Pressable accessibilityRole="button" disabled={busy} onPress={() => setStep(step - 1)} style={styles.secondary}>
          <Text style={styles.secondaryText}>Назад</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" disabled={busy} onPress={step < 2 ? () => setStep(step + 1) : submit}
          style={[styles.primary, busy && styles.disabled]}>
          <Text style={styles.primaryText}>{step < 2 ? "Далее" : room ? (busy ? "Сохраняем…" : "Сохранить") : (busy ? "Собираем сетку…" : "Начать игру")}</Text>
        </Pressable>
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 18, backgroundColor: colors.surface, padding: 20 },
  cardTitle: { color: colors.ink, fontSize: 24, fontWeight: "700" },
  cardText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  kicker: { color: colors.muted, fontSize: 12, fontWeight: "700", letterSpacing: 1.6 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  close: { color: colors.muted, fontSize: 30, lineHeight: 32 },
  progress: { flexDirection: "row", gap: 6 },
  progressPart: { flex: 1, height: 4, borderRadius: 4, backgroundColor: colors.line },
  progressActive: { backgroundColor: colors.ink },
  option: { minHeight: 56, gap: 3, borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 13, justifyContent: "center" },
  optionSelected: { borderColor: colors.ink, backgroundColor: colors.related },
  optionTitle: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 8, flexWrap: "wrap" },
  primary: { minHeight: 52, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, paddingVertical: 10 },
  primaryText: { color: colors.surface, fontSize: 16, fontWeight: "700" },
  secondary: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, paddingVertical: 8 },
  secondaryText: { color: colors.accent, fontSize: 15, fontWeight: "600", textAlign: "center" },
  disabled: { opacity: 0.45 },
  error: { color: colors.danger, fontSize: 15 },
});
