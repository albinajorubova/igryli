import { useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { DIFFICULTIES, GIVEN_COUNTS, gameSettingsSchema, timeLimitSeconds, type Difficulty, type FeedbackMode, type PlayMode, type SessionMode } from "@sudoku/shared";
import { startSolo } from "../src/features/start-game/model/start-solo";
import { AccountAccess } from "../src/features/account/ui/AccountAccess";
import { startRoom } from "../src/features/start-game/model/start-room";
import { parseInviteLink } from "../src/features/start-game/model/invite-link";
import { useGameServices, type GameServices } from "../src/entities/game/api";
import type { StorageRead } from "../src/shared/storage/game-storage";
import { SettingsButton } from "../src/shared/ui/SettingsButton";
import { colors } from "../src/shared/ui/theme";

const difficultyLabels: Record<Difficulty, string> = { easy: "Легко", medium: "Средне", hard: "Сложно" };
const modeOptions: { value: PlayMode; title: string; detail: string }[] = [
  { value: "relaxed", title: "Без ограничений", detail: "Играйте в своём темпе. Время просто показывается на экране." },
  { value: "timed", title: "На время", detail: "Успейте решить сетку до конца таймера." },
  { value: "lives", title: "На жизни", detail: "Три ошибки остановят игру. Неверные цифры видны сразу." },
];

export default function HomeScreen() {
  const services = useGameServices();
  return <Home key={services.origin} services={services} />;
}

function Home({ services }: { services: GameServices }) {
  const insets = useSafeAreaInsets();
  const [lastGame, setLastGame] = useState<StorageRead<string> | null>(null);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState("");
  const [sessionMode, setSessionMode] = useState<SessionMode | null>(null);
  const [step, setStep] = useState(0);
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [playMode, setPlayMode] = useState<PlayMode>("relaxed");
  const [feedback, setFeedback] = useState<FeedbackMode>("off");
  const [hints, setHints] = useState(false);
  const [gameId, setGameId] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [profileSaved, setProfileSaved] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const storageVersion = useRef(0);
  const resumeId = lastGame?.status === "ready" ? lastGame.value : null;
  const copiedInvite = parseInviteLink(inviteLink);

  async function refreshLastGame() {
    const version = ++storageVersion.current;
    setLastGame(null);
    const result = await services.storage.readLastGameId();
    if (version === storageVersion.current) setLastGame(result);
  }

  useEffect(() => {
    void refreshLastGame();
    return () => {
      storageVersion.current += 1;
      clearTimeout(toastTimer.current);
    };
  }, []);

  function showProfileSaved() {
    clearTimeout(toastTimer.current);
    setProfileSaved(true);
    toastTimer.current = setTimeout(() => setProfileSaved(false), 4000);
  }

  async function newGame() {
    if (!sessionMode) return;
    setStarting(true);
    setMessage("");
    try {
      const settings = gameSettingsSchema.parse({
        difficulty, playMode, feedbackMode: playMode === "lives" ? "always" : feedback,
        hints: playMode !== "lives" && feedback === "check" && hints,
      });
      const { id, savedForResume } = await (sessionMode === "solo" ? startSolo : startRoom)(settings, services);
      if (savedForResume) {
        storageVersion.current += 1;
        setLastGame({ status: "ready", value: id });
      }
      router.push({ pathname: "/game/[id]", params: { id, ...(savedForResume ? {} : { unsaved: "1" }) } });
    } catch {
      setMessage(sessionMode === "solo" ? "Не удалось создать игру. Проверьте соединение и повторите попытку." :
        "Не удалось создать комнату или сохранить доступ к ней. Повторите попытку.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.lead}>
          <Text style={styles.kicker}>СЕТКА 9 × 9</Text>
          <View style={styles.row}>
            <Text style={styles.title}>Судоку</Text>
            <SettingsButton disabled={starting} onPress={() => router.push("/settings")} />
          </View>
          <Text style={styles.description}>Выберите свой ритм. Цифры не должны повторяться в строке, столбце и квадрате 3 × 3.</Text>
          <AccountAccess origin={services.origin} onSaved={showProfileSaved} />
        </View>
        {sessionMode === null ? (
          <View style={styles.modes}>
            {(["solo", "duo"] as const).map((value) => (
              <View key={value} style={styles.card}>
                <Text style={styles.kicker}>{value === "solo" ? "ОДИН ИГРОК" : "ДВА ИГРОКА"}</Text>
                <Text style={styles.cardTitle}>{value === "solo" ? "Решайте сами" : "Решайте вместе"}</Text>
                <Text style={styles.cardText}>{value === "solo" ? "Спокойная партия, таймер или три жизни. Продолжайте игру после перезапуска." :
                  "Создайте общую комнату и пригласите друга в одну сетку."}</Text>
                <Pressable accessibilityRole="button" onPress={() => { setSessionMode(value); setStep(0); setMessage(""); }} style={styles.primary}>
                  <Text style={styles.primaryText}>{value === "solo" ? "Новая игра  ↗" : "Создать комнату  ↗"}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.kicker}>{sessionMode === "solo" ? "ОДИН ИГРОК" : "ДВА ИГРОКА"} · {step + 1} / 3</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Закрыть настройки" onPress={() => setSessionMode(null)}>
                <Text style={styles.close}>×</Text>
              </Pressable>
            </View>
            <View style={styles.progress}>
              {[0, 1, 2].map((index) => <View key={index} style={[styles.progressPart, index <= step && styles.progressActive]} />)}
            </View>
            <Text style={styles.cardTitle}>{["Сложность", "Режим игры", "Помощь в игре"][step]}</Text>
            {step === 0 && (
              <>
                <Text style={styles.cardText}>Уровни основаны на числе открытых цифр, а не на времени решения.</Text>
                {DIFFICULTIES.map((value) => (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: difficulty === value }}
                    onPress={() => setDifficulty(value)} style={[styles.option, difficulty === value && styles.optionSelected]}>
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
                    onPress={() => setPlayMode(option.value)} style={[styles.option, playMode === option.value && styles.optionSelected]}>
                    <Text style={styles.optionTitle}>{option.title}</Text>
                    <Text style={styles.cardText}>{option.detail}</Text>
                  </Pressable>
                ))}
                {playMode === "timed" && <Text style={styles.cardText}>Лимит этой сетки: {timeLimitSeconds(difficulty) / 60} мин.</Text>}
              </>
            )}
            {step === 2 && (
              <>
                {playMode === "lives" ? <Text style={styles.cardText}>Ошибки показываются сразу. После третьей ошибки {sessionMode === "duo" ? "общая партия остановится" : "можно сбросить сетку"}.</Text> : (
                  <>
                    <Text style={styles.cardText}>Дополнительная проверка не меняет выбранный режим.</Text>
                    {(["off", "check"] as const).map((value) => (
                      <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: feedback === value }}
                        onPress={() => { setFeedback(value); if (value === "off") setHints(false); }}
                        style={[styles.option, feedback === value && styles.optionSelected]}>
                        <Text style={styles.optionTitle}>{value === "off" ? "Без подсветки ответов" : "Подсвечивать после проверки"}</Text>
                      </Pressable>
                    ))}
                    {feedback === "check" && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: hints }}
                      onPress={() => setHints(!hints)} style={[styles.option, hints && styles.optionSelected]}>
                      <Text style={styles.optionTitle}>{hints ? "☑" : "□"} Показать верные и неверные клетки</Text>
                    </Pressable>}
                  </>
                )}
                <Text style={styles.cardText}>{difficultyLabels[difficulty]} · {modeOptions.find((option) => option.value === playMode)?.title}</Text>
              </>
            )}
            <View style={styles.actions}>
              {step > 0 && <Pressable accessibilityRole="button" onPress={() => setStep(step - 1)} style={styles.secondary}>
                <Text style={styles.secondaryText}>Назад</Text>
              </Pressable>}
              {step < 2 ? <Pressable accessibilityRole="button" onPress={() => setStep(step + 1)} style={styles.primary}>
                <Text style={styles.primaryText}>Далее</Text>
              </Pressable> : <Pressable accessibilityRole="button" disabled={starting} onPress={() => void newGame()}
                style={[styles.primary, starting && styles.disabled]}>
                <Text style={styles.primaryText}>{starting ? "Собираем сетку…" : sessionMode === "solo" ? "Начать игру" : "Создать комнату"}</Text>
              </Pressable>}
            </View>
          </View>
        )}
        <View style={styles.resume}>
          {lastGame === null && <ActivityIndicator accessibilityLabel="Ищем сохранённую игру" color={colors.accent} />}
          {resumeId && <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/game/[id]", params: { id: resumeId } })} style={styles.secondary}>
            <Text style={styles.secondaryText}>Продолжить последнюю игру</Text>
          </Pressable>}
          {lastGame?.status === "error" && <Pressable accessibilityRole="button" onPress={() => void refreshLastGame()} style={styles.secondary}>
            <Text style={styles.secondaryText}>Не удалось прочитать игру · Повторить</Text>
          </Pressable>}
          <TextInput accessibilityLabel="ID игры" autoCapitalize="none" autoCorrect={false} onChangeText={setGameId}
            placeholder="ID игры для восстановления" placeholderTextColor={colors.muted} style={styles.input} value={gameId} />
          <Pressable accessibilityRole="button" disabled={!gameId.trim()}
            onPress={() => router.push({ pathname: "/game/[id]", params: { id: gameId.trim() } })}
            style={[styles.secondary, !gameId.trim() && styles.disabled]}><Text style={styles.secondaryText}>Открыть по ID</Text></Pressable>
          <TextInput accessibilityLabel="Ссылка-приглашение" autoCapitalize="none" autoCorrect={false}
            onChangeText={setInviteLink} placeholder="Вставьте ссылку-приглашение"
            placeholderTextColor={colors.muted} style={styles.input} value={inviteLink} />
          {inviteLink.trim() !== "" && !copiedInvite && <Text style={styles.error}>Проверьте ссылку-приглашение.</Text>}
          <Pressable accessibilityRole="button" disabled={!copiedInvite}
            onPress={() => copiedInvite && router.push({ pathname: "/game/[id]", params: copiedInvite })}
            style={[styles.secondary, !copiedInvite && styles.disabled]}>
            <Text style={styles.secondaryText}>Присоединиться по ссылке</Text>
          </Pressable>
        </View>
        {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      </ScrollView>
      <View pointerEvents="none" style={[styles.toast, { bottom: 16 + insets.bottom, right: 16 + insets.right }]}>
        <Text accessibilityLiveRegion="polite" style={profileSaved ? styles.toastText : undefined}>
          {profileSaved ? "Профиль сохранён" : ""}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { width: "100%", maxWidth: 680, alignSelf: "center", gap: 20, paddingHorizontal: 20, paddingVertical: 24, paddingBottom: 48 },
  lead: { gap: 8, paddingVertical: 6 },
  kicker: { color: colors.muted, fontSize: 12, fontWeight: "700", letterSpacing: 1.6 },
  title: { color: colors.ink, fontSize: 46, lineHeight: 50, fontWeight: "700" },
  description: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  modes: { gap: 14 },
  card: { gap: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 18, backgroundColor: colors.surface, padding: 20 },
  cardTitle: { color: colors.ink, fontSize: 24, fontWeight: "700" },
  cardText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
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
  resume: { gap: 10, paddingTop: 4 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: 14, fontSize: 15, color: colors.ink },
  disabled: { opacity: 0.45 },
  error: { color: colors.danger, fontSize: 15 },
  toast: { position: "absolute", maxWidth: "90%" },
  toastText: { color: colors.success, backgroundColor: colors.successSoft, padding: 12, borderWidth: 1,
    borderColor: colors.success, borderRadius: 12, overflow: "hidden", fontSize: 15, elevation: 3 },
});
