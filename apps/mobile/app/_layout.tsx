import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ApiServerProvider } from "../src/shared/config/api-server";
import { colors } from "../src/shared/ui/theme";

export default function RootLayout() {
  return (
    <ApiServerProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: colors.bg }, headerTintColor: colors.ink, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="game/[id]" options={{ title: "Игра", headerShown: false }} />
        <Stack.Screen name="rooms" options={{ title: "Комнаты" }} />
        <Stack.Screen name="settings" options={{ title: "Настройки", headerBackButtonDisplayMode: "minimal" }} />
      </Stack>
    </ApiServerProvider>
  );
}
