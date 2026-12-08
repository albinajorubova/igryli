import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../../shared/ui/theme";

export function ProfileSavedToast({ saves }: { saves: number }) {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!saves) return;
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
  }, [saves]);

  return (
    <View pointerEvents="none" style={[styles.toast, { bottom: 16 + insets.bottom, right: 16 + insets.right }]}>
      <Text accessibilityLiveRegion="polite" style={visible ? styles.text : undefined}>{visible ? "Профиль сохранён" : ""}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: { position: "absolute", maxWidth: "90%" },
  text: { color: colors.success, backgroundColor: colors.successSoft, padding: 12, borderWidth: 1,
    borderColor: colors.success, borderRadius: 12, overflow: "hidden", fontSize: 15, elevation: 3 },
});
