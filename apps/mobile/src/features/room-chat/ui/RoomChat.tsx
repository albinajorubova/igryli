import { useCallback, type ComponentRef, type RefObject } from "react";
import { useFocusEffect } from "expo-router";
import { BlurView } from "expo-blur";
import { BackHandler, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PlayerSeat, RoomMove } from "@sudoku/shared";
import { colors } from "../../../shared/ui/theme";

type Props = {
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  moves: RoomMove[];
  gameId: string;
  selfSeat: PlayerSeat;
  onClose: () => void;
};

export function RoomChat({ blurTarget, moves, gameId, selfSeat, onClose }: Props) {
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <BlurView pointerEvents="none" blurTarget={blurTarget} blurMethod="dimezisBlurView" intensity={20}
        style={StyleSheet.absoluteFill} />
      <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
      <SafeAreaView edges={["bottom", "left", "right"]} style={styles.sheet}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>Чат комнаты</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
            <Text style={styles.closeText}>Закрыть</Text>
          </Pressable>
        </View>
        <FlatList style={styles.list} data={moves} keyExtractor={(move) => `${move.gameId}:${move.revision}`}
          contentContainerStyle={styles.feed} maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 24 }}
          ListEmptyComponent={<Text style={styles.meta}>Здесь появятся ходы этой комнаты.</Text>}
          renderItem={({ item }) => <View style={styles.move}>
            <Text style={styles.moveTitle}>{item.actorSeat === selfSeat ? "Вы" : "Друг"} · {item.value ? `Цифра ${item.value}` : "Клетка очищена"}</Text>
            <Text style={styles.meta}>Строка {item.row + 1}, столбец {item.col + 1}</Text>
            {item.gameId !== gameId && <Text style={styles.meta}>Другая партия комнаты</Text>}
          </View>} />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { position: "absolute", right: 0, bottom: 0, left: 0, height: "50%", backgroundColor: colors.surface,
    borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, gap: 8 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { flexShrink: 1, color: colors.ink, fontSize: 20, fontWeight: "700" },
  close: { minHeight: 48, justifyContent: "center", paddingHorizontal: 10 },
  closeText: { color: colors.accent, fontSize: 15, fontWeight: "600" },
  list: { flex: 1 },
  feed: { gap: 8 },
  move: { padding: 10, gap: 4, borderRadius: 10, backgroundColor: colors.bg },
  moveTitle: { color: colors.ink, fontWeight: "600" },
  meta: { color: colors.muted },
});
