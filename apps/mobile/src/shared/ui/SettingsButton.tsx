import { Pressable, StyleSheet, Text } from "react-native";
import { colors } from "./theme";

export function SettingsButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Настройки" disabled={disabled}
      onPress={onPress} style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.icon}>⚙︎</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  icon: { color: colors.ink, fontSize: 24 },
  disabled: { opacity: 0.45 },
});
