import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { GameSettings, RoomLobby as Lobby, RoomLobbyAction } from "@sudoku/shared";
import type { GameServices } from "../../../entities/game/api";
import { mobileWebUrl } from "../../../shared/config/runtime";
import { colors } from "../../../shared/ui/theme";
import { createInviteLink } from "../../start-game/model/invite-link";
import { GameSettingsSteps } from "../../start-game/ui/GameSettingsSteps";

const difficulty = { easy: "Легко", medium: "Средне", hard: "Сложно" };
const modes = { relaxed: "Без ограничений", timed: "На время", lives: "На жизни" };

export function RoomLobby({ initial, client, credential, invite, onStarted }: {
  initial: Lobby; client: GameServices["gameClient"]; credential: string; invite: string | null; onStarted: () => void;
}) {
  const [lobby, setLobby] = useState(initial);
  const [draft, setDraft] = useState<GameSettings | null>(null);
  const draftRevision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const version = useRef(0);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const started = useRef(false);
  const onStartedRef = useRef(onStarted);
  onStartedRef.current = onStarted;

  function apply(next: Lobby) {
    if (!mounted.current || started.current) return;
    setRefreshFailed(false);
    setLobby(next);
    if (next.gameId) {
      started.current = true;
      onStartedRef.current();
    }
  }

  useEffect(() => {
    mounted.current = true;
    let refreshing = false;
    // shortcut: the lobby polls while open, use the room stream if presence needs faster updates.
    const timer = setInterval(async () => {
      if (started.current || inFlight.current || refreshing) return;
      const request = version.current;
      refreshing = true;
      try {
        const next = await client.lobby(initial.id, credential);
        if (request === version.current) apply(next);
      } catch {
        if (mounted.current && request === version.current) setRefreshFailed(true);
      } finally { refreshing = false; }
    }, 2500);
    return () => { mounted.current = false; version.current++; clearInterval(timer); };
  }, [client, credential, initial.id]);

  async function act(action: RoomLobbyAction) {
    if (inFlight.current) return false;
    inFlight.current = true;
    version.current++;
    setBusy(true);
    setError("");
    try {
      apply(await client.lobbyAction(lobby.id, credential, action));
      return true;
    } catch {
      if (mounted.current) setError("Не удалось применить действие. Проверьте актуальные условия комнаты.");
      return false;
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function save(settings: GameSettings) {
    if (await act({ type: "settings", revision: draftRevision.current, settings })) setDraft(null);
  }

  const ready = lobby.readySeats.includes(lobby.selfSeat);
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>Комната ожидания</Text>
      <Text style={styles.text}>Участники: {lobby.players.length} из 2</Text>
      <Text style={styles.text}>{difficulty[lobby.settings.difficulty]} · {modes[lobby.settings.playMode]} · {
        lobby.settings.feedbackMode === "off" ? "Без проверки" : lobby.settings.feedbackMode === "check" ? "Проверка по кнопке" : "Проверка каждого хода"
      }</Text>
      <Text accessibilityLiveRegion="polite" style={styles.text}>Готовы: {lobby.readySeats.length} из 2</Text>
      {invite && lobby.players.length === 1 && <Option label="Поделиться ссылкой" onPress={() => {
        void Share.share({ message: createInviteLink(lobby.id, invite, mobileWebUrl) }).catch(() => setError("Не удалось отправить ссылку."));
      }} />}
      {lobby.selfSeat === 1 && <Option label="Настройки партии" disabled={busy} onPress={() => {
        draftRevision.current = lobby.settingsRevision;
        setDraft({ ...lobby.settings });
      }} />}
      <Option label={ready ? "Снять готовность" : "Готов"} disabled={busy}
        onPress={() => void act({ type: "ready", revision: lobby.settingsRevision, ready: !ready })} />
      {lobby.selfSeat === 1 && <Option label="Начать" disabled={busy || lobby.readySeats.length !== 2}
        onPress={() => void act({ type: "start", revision: lobby.settingsRevision })} />}
      {refreshFailed && <Text accessibilityRole="alert" style={styles.error}>Не удалось обновить комнату. Пробуем снова.</Text>}
      {error !== "" && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <Modal visible={draft !== null} transparent onRequestClose={() => { if (!busy) setDraft(null); }}>
        <SafeAreaView style={styles.backdrop}>
          <ScrollView style={styles.card}>
            {draft && <GameSettingsSteps room draft={draft} onChange={setDraft} busy={busy} error={error}
              onClose={() => setDraft(null)} onSubmit={(settings) => void save(settings)} />}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

function Option({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, disabled && styles.disabled]}><Text style={styles.text}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  section: { gap: 8, padding: 16 },
  title: { color: colors.ink, fontSize: 24, fontWeight: "700" },
  text: { color: colors.ink, fontSize: 16 },
  error: { color: colors.danger, fontSize: 15 },
  button: { minHeight: 48, paddingHorizontal: 12, justifyContent: "center", borderWidth: 1, borderColor: colors.line, borderRadius: 10 },
  disabled: { opacity: 0.4 },
  backdrop: { flex: 1, justifyContent: "center", padding: 16, backgroundColor: "rgba(25, 22, 20, 0.55)" },
  card: { flexGrow: 0, borderRadius: 18, backgroundColor: colors.surface },
});
