import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { accountProfileUpdateSchema, accountSessionTokenSchema, requestLoginCodeSchema, verifyLoginCodeSchema, type AccountProfile, type ErrorCode } from "@sudoku/shared";
import { createAccountClient } from "../../../entities/account/api/account-client";
import { ApiRequestError } from "../../../shared/api/http";
import { gameStorageKey } from "../../../shared/config/server-address";
import { colors } from "../../../shared/ui/theme";

const messages: Partial<Record<ErrorCode, string>> = {
  invalid_login_code: "Код неверный или устарел. Проверьте код или запросите новый.",
  login_code_cooldown: "Подождите минуту между запросами кода.",
  email_login_unavailable: "Отправка писем на этом сервере сейчас недоступна.",
  local_login_requires_test_email: "Для локального входа используйте адрес на .test, например player@example.test.",
  username_taken: "Это имя для приглашений уже занято.",
};

export function AccountAccess({ origin, onSaved }: { origin: string; onSaved: () => void }) {
  const client = useMemo(() => createAccountClient(origin), [origin]);
  const storageKey = gameStorageKey("sudoku-account-session", origin, null);
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<{ token: string; profile: AccountProfile } | null>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);

  function showProfile(token: string, profile: AccountProfile) {
    setSession({ token, profile });
    setUsername(profile.username ?? "");
    setDisplayName(profile.displayName ?? "");
  }

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.code : null;
      if (code === "account_session_required") {
        await SecureStore.deleteItemAsync(storageKey).catch(() => undefined);
        setSession(null);
        setRestoreFailed(false);
        setError("Сессия истекла. Войдите снова.");
      } else {
        const message = code ? messages[code] : undefined;
        setError(message ?? "Не удалось выполнить запрос. Попробуйте ещё раз.");
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function restore() {
    return run(async () => {
      setRestoreFailed(true);
      const saved = accountSessionTokenSchema.safeParse(await SecureStore.getItemAsync(storageKey));
      if (saved.success) showProfile(saved.data, await client.profile(saved.data));
      setRestoreFailed(false);
    });
  }

  useEffect(() => { void restore(); }, []);

  function send() {
    return run(async () => {
      const parsed = requestLoginCodeSchema.safeParse({ email: sentTo || email });
      if (!parsed.success) { setError("Введите действительный email."); return; }
      await client.requestCode(parsed.data.email);
      setSentTo(parsed.data.email);
      setCode("");
    });
  }

  function login() {
    return run(async () => {
      const parsed = verifyLoginCodeSchema.safeParse({ email: sentTo, code });
      if (!parsed.success) { setError("Введите восемь цифр из письма."); return; }
      const result = await client.login(parsed.data.email, parsed.data.code);
      showProfile(result.token, result.account);
      setSentTo("");
      setCode("");
      try {
        await SecureStore.setItemAsync(storageKey, result.token);
      } catch {
        setError("Вход выполнен. Не удалось сохранить сессию на устройстве.");
      }
    });
  }

  function save() {
    if (!session) return;
    void run(async () => {
      const parsed = accountProfileUpdateSchema.safeParse({ username, displayName });
      if (!parsed.success) {
        setError("Укажите отображаемое имя и имя для приглашений из 3–24 латинских букв, цифр или знаков подчёркивания.");
        return;
      }
      showProfile(session.token, await client.save(session.token, parsed.data));
      setOpen(false);
      onSaved();
    });
  }

  function logout() {
    if (!session) return;
    void run(async () => {
      await client.logout(session.token);
      setSession(null);
      await SecureStore.deleteItemAsync(storageKey);
    });
  }

  function close() {
    if (!locked.current) setOpen(false);
  }

  return (
    <>
      <AccountButton label={session ? "Аккаунт" : "Войти в аккаунт"} onPress={() => setOpen(true)} />
      <Modal visible={open} transparent animationType="none" onRequestClose={close}>
        <SafeAreaView style={styles.backdrop}>
          <KeyboardAvoidingView style={styles.center} behavior="height">
            <ScrollView style={styles.card} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <View style={styles.header}>
                <Text accessibilityRole="header" style={styles.title}>{session ? "Аккаунт" : "Войти в аккаунт"}</Text>
                <Pressable onPress={close} disabled={busy} accessibilityRole="button" accessibilityLabel="Закрыть" style={styles.close}>
                  <Text style={styles.title}>×</Text>
                </Pressable>
              </View>
              {session ? (
                <>
                  <Text style={styles.note}>{session.profile.email}</Text>
                  <Text style={styles.label}>Имя для приглашений</Text>
                  <TextInput accessibilityLabel="Имя для приглашений" value={username} onChangeText={setUsername}
                    editable={!busy} maxLength={24} autoCapitalize="none" autoCorrect={false} style={styles.input} />
                  <Text style={styles.label}>Отображаемое имя</Text>
                  <TextInput accessibilityLabel="Отображаемое имя" value={displayName} onChangeText={setDisplayName}
                    editable={!busy} maxLength={64} style={styles.input} />
                  <AccountButton label="Сохранить" onPress={save} primary disabled={busy} />
                  <AccountButton label="Выйти" onPress={logout} disabled={busy} />
                </>
              ) : restoreFailed ? (
                <AccountButton label="Повторить загрузку" onPress={() => void restore()} disabled={busy} />
              ) : sentTo ? (
                <>
                  <Text style={styles.note}>Введите код для {sentTo}.</Text>
                  <Text style={styles.label}>Код из письма</Text>
                  <TextInput accessibilityLabel="Код из письма" value={code} onChangeText={setCode} editable={!busy}
                    maxLength={8} keyboardType="number-pad" autoComplete="one-time-code" style={styles.input} />
                  <AccountButton label="Войти" onPress={() => void login()} primary disabled={busy} />
                  <AccountButton label="Запросить новый код" onPress={() => void send()} disabled={busy} />
                  <AccountButton label="Изменить email" onPress={() => { setSentTo(""); setCode(""); setError(""); }} disabled={busy} />
                </>
              ) : (
                <>
                  <Text style={styles.label}>Email</Text>
                  <TextInput accessibilityLabel="Email" value={email} onChangeText={setEmail} editable={!busy} maxLength={254}
                    keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} style={styles.input} />
                  <AccountButton label="Получить код" onPress={() => void send()} primary disabled={busy} />
                </>
              )}
              {busy && <ActivityIndicator accessibilityLabel="Выполняем запрос" color={colors.accent} />}
              {error !== "" && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

function AccountButton({ label, onPress, primary, disabled }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
      style={[styles.button, primary && styles.primary, disabled && styles.disabled]}>
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(25, 22, 20, 0.55)" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 16 },
  card: { width: "100%", maxWidth: 520, flexGrow: 0, borderRadius: 18, backgroundColor: colors.surface },
  content: { padding: 18, gap: 10 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: colors.ink, fontSize: 22, fontWeight: "700" },
  close: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  label: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  note: { color: colors.muted, fontSize: 15 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, color: colors.ink },
  button: { minHeight: 48, borderWidth: 1, borderColor: colors.accent, borderRadius: 12, alignItems: "center", justifyContent: "center", padding: 8 },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: "600", textAlign: "center" },
  primary: { borderColor: colors.ink, backgroundColor: colors.ink },
  primaryText: { color: colors.surface },
  disabled: { opacity: 0.45 },
  error: { color: colors.danger, fontSize: 15 },
});
