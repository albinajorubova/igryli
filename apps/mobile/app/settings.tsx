import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { createGameClient } from "../src/entities/game/api/game-client";
import { defaultApiOrigin, useApiServer } from "../src/shared/config/api-server";
import { parseServerAddress } from "../src/shared/config/server-address";
import { colors } from "../src/shared/ui/theme";

export default function SettingsScreen() {
  const { origin, saveOrigin } = useApiServer();
  const [address, setAddress] = useState(origin);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const busyRef = useRef(false);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => busyRef.current);
    return () => subscription.remove();
  }, []));

  async function save(useDefault = false) {
    if (busyRef.current) return;
    const next = useDefault ? defaultApiOrigin : parseServerAddress(address);
    if (!next) {
      setMessage("Введите HTTPS-адрес сервера без пути, например https://example.trycloudflare.com.");
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      try {
        await createGameClient(next).checkHealth();
      } catch {
        setMessage("Сервер Sudoku не ответил. Проверьте адрес и убедитесь, что туннель запущен.");
        return;
      }
      try {
        await saveOrigin(useDefault ? null : next);
      } catch {
        setMessage("Не удалось сохранить адрес на устройстве. Повторите попытку.");
        return;
      }
      if (next !== origin) router.dismissTo("/");
      else if (router.canGoBack()) router.back();
      else router.replace("/");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <SafeAreaView edges={["bottom", "left", "right"]} style={styles.safe}>
      <Stack.Screen options={{ headerBackVisible: !busy, gestureEnabled: !busy }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Адрес сервера</Text>
        <TextInput value={address} onChangeText={(text) => { setAddress(text); setMessage(""); }}
          editable={!busy} accessibilityLabel="Адрес сервера" placeholder="https://example.trycloudflare.com"
          placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} />
        <Text style={styles.note}>Вставьте HTTPS-адрес туннеля. Приглашение в комнату вводится на главном экране.</Text>
        {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save()} style={[styles.primary, busy && styles.disabled]}>
          <Text style={styles.primaryText}>{busy ? "Проверяем сервер…" : "Проверить и сохранить"}</Text>
        </Pressable>
        {origin !== defaultApiOrigin &&
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save(true)} style={[styles.secondary, busy && styles.disabled]}>
            <Text style={styles.secondaryText}>Вернуть исходный адрес</Text>
          </Pressable>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { width: "100%", maxWidth: 680, alignSelf: "center", gap: 12, padding: 20 },
  label: { color: colors.ink, fontSize: 20, fontWeight: "700" },
  input: { minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.surface, paddingHorizontal: 14, fontSize: 16, color: colors.ink },
  note: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 15 },
  primary: { minHeight: 52, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  primaryText: { color: colors.surface, fontSize: 16, fontWeight: "700" },
  secondary: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: colors.accent, fontSize: 15, fontWeight: "600" },
  disabled: { opacity: 0.45 },
});
