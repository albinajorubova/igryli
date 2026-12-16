import { useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { gameSettingsSchema, type GameSettings } from "@sudoku/shared";
import { startSolo } from "../src/features/start-game/model/start-solo";
import { GameSettingsSteps } from "../src/features/start-game/ui/GameSettingsSteps";
import { AccountAccess } from "../src/features/account/ui/AccountAccess";
import { ProfileSavedToast } from "../src/features/account/ui/ProfileSavedToast";
import { parseInviteLink } from "../src/features/start-game/model/invite-link";
import { useGameServices, type GameServices } from "../src/entities/game/api";
import { ApiRequestError } from "../src/shared/api/http";
import { readAccountToken } from "../src/shared/storage/account-session";
import type { StorageRead } from "../src/shared/storage/game-storage";
import { SettingsButton } from "../src/shared/ui/SettingsButton";
import { colors } from "../src/shared/ui/theme";

export default function HomeScreen() {
  const services = useGameServices();
  return <Home key={services.origin} services={services} />;
}

function Home({ services }: { services: GameServices }) {
  const [lastGame, setLastGame] = useState<StorageRead<string> | null>(null);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState("");
  const [choosingSolo, setChoosingSolo] = useState(false);
  const [soloDraft, setSoloDraft] = useState(() => gameSettingsSchema.parse({}));
  const [gameId, setGameId] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [profileSaves, setProfileSaves] = useState(0);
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
    return () => { storageVersion.current += 1; };
  }, []);

  async function newGame(settings: GameSettings) {
    if (!choosingSolo || starting) return;
    setStarting(true);
    setMessage("");
    try {
      const accountToken = await readAccountToken(services.origin);
      const { id, savedForResume } = await startSolo(settings, services, accountToken);
      if (savedForResume) {
        storageVersion.current += 1;
        setLastGame({ status: "ready", value: id });
      }
      router.push({ pathname: "/game/[id]", params: { id, ...(savedForResume ? {} : { unsaved: "1" }) } });
    } catch (error) {
      setMessage(error instanceof ApiRequestError && error.code === "account_session_required"
        ? "Сессия истекла. Откройте аккаунт и войдите снова."
        : "Не удалось создать игру. Проверьте соединение и повторите попытку.");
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
          <AccountAccess origin={services.origin} onSaved={() => setProfileSaves((count) => count + 1)} />
        </View>
        {!choosingSolo ? (
          <View style={styles.modes}>
            {(["solo", "duo"] as const).map((value) => (
              <View key={value} style={styles.card}>
                <Text style={styles.kicker}>{value === "solo" ? "ОДИН ИГРОК" : "ДВА ИГРОКА"}</Text>
                <Text style={styles.cardTitle}>{value === "solo" ? "Решайте сами" : "Решайте вместе"}</Text>
                <Text style={styles.cardText}>{value === "solo" ? "Спокойная партия, таймер или три жизни. Продолжайте игру после перезапуска." :
                  "Создайте общую комнату и пригласите друга в одну сетку."}</Text>
                <Pressable accessibilityRole="button" onPress={() => {
                  if (value === "duo") router.push("/rooms");
                  else { setChoosingSolo(true); setMessage(""); }
                }} style={styles.primary}>
                  <Text style={styles.primaryText}>{value === "solo" ? "Новая игра  ↗" : "Комнаты  ↗"}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <GameSettingsSteps draft={soloDraft} onChange={setSoloDraft} busy={starting} error={message}
            onClose={() => setChoosingSolo(false)} onSubmit={(settings) => void newGame(settings)} />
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
        {!choosingSolo && !!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      </ScrollView>
      <ProfileSavedToast saves={profileSaves} />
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
  primary: { minHeight: 52, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, paddingVertical: 10 },
  primaryText: { color: colors.surface, fontSize: 16, fontWeight: "700" },
  secondary: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, paddingVertical: 8 },
  secondaryText: { color: colors.accent, fontSize: 15, fontWeight: "600", textAlign: "center" },
  resume: { gap: 10, paddingTop: 4 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: 14, fontSize: 15, color: colors.ink },
  disabled: { opacity: 0.45 },
  error: { color: colors.danger, fontSize: 15 },
});
