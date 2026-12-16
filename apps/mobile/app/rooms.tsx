import { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { AccountGame } from "@sudoku/shared";
import { createAccountClient } from "../src/entities/account/api/account-client";
import { useGameServices, type GameServices } from "../src/entities/game/api";
import { startRoom } from "../src/features/start-game/model/start-room";
import { readAccountToken } from "../src/shared/storage/account-session";
import { colors } from "../src/shared/ui/theme";

const difficulty = { easy: "Легко", medium: "Средне", hard: "Сложно" };

export default function RoomsScreen() {
  const services = useGameServices();
  return <Rooms key={services.origin} services={services} />;
}

function Rooms({ services }: { services: GameServices }) {
  const [games, setGames] = useState<AccountGame[]>([]);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "guest" | "error">("loading");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  useFocusEffect(useCallback(() => {
    let active = true;
    setListStatus("loading");
    void (async () => {
      try {
        const token = await readAccountToken(services.origin);
        if (!token) { if (active) setListStatus("guest"); return; }
        const rows = await createAccountClient(services.origin).games(token);
        if (active) { setGames(rows); setListStatus("ready"); }
      } catch { if (active) setListStatus("error"); }
    })();
    return () => { active = false; };
  }, [services.origin]));

  async function create() {
    if (creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const result = await startRoom(services, await readAccountToken(services.origin));
      router.push({ pathname: "/game/[id]", params: { id: result.id, ...(result.savedForResume ? {} : { unsaved: "1" }) } });
    } catch { setCreateError("Не удалось создать комнату. Проверьте соединение и вход в аккаунт."); }
    finally { setCreating(false); }
  }

  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" disabled={creating} onPress={() => void create()} style={styles.primary}>
          <Text style={styles.primaryText}>{creating ? "Создаём комнату…" : "Создать комнату"}</Text>
        </Pressable>
        {createError !== "" && <Text accessibilityRole="alert" style={styles.error}>{createError}</Text>}
        <Text accessibilityRole="header" style={styles.title}>Мои партии</Text>
        {listStatus === "loading" && <Text style={styles.note}>Загружаем партии…</Text>}
        {listStatus === "guest" && <Text style={styles.note}>Войдите в аккаунт на главной, чтобы увидеть свои партии.</Text>}
        {listStatus === "error" && <Text accessibilityRole="alert" style={styles.error}>Не удалось загрузить партии. Проверьте вход в аккаунт.</Text>}
        {listStatus === "ready" && games.length === 0 && <Text style={styles.note}>Сохранённых партий пока нет.</Text>}
        {games.map((game) => (
          <View key={game.id} style={styles.row}>
            <Text style={styles.note}>{game.roomId ? "Вдвоём" : "Один игрок"} · {difficulty[game.difficulty]} · {new Date(game.createdAt).toLocaleDateString("ru-RU")}</Text>
            <Pressable accessibilityRole="button" style={styles.link} onPress={() => router.push({
              pathname: "/game/[id]", params: game.isComplete ? { id: game.id, history: "1" } : { id: game.roomId ?? game.id },
            })}><Text style={styles.linkText}>{game.isComplete ? "Посмотреть результат" : "Продолжить"}</Text></Pressable>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 12, width: "100%", maxWidth: 680, alignSelf: "center" },
  row: { padding: 12, gap: 4, backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.line },
  title: { fontSize: 23, fontWeight: "700", color: colors.ink },
  note: { color: colors.muted, fontSize: 15 },
  error: { color: colors.danger, fontSize: 15 },
  primary: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.ink },
  primaryText: { color: colors.surface, fontSize: 16, fontWeight: "700" },
  link: { minHeight: 44, justifyContent: "center" },
  linkText: { color: colors.accent, fontSize: 16, fontWeight: "600" },
});
