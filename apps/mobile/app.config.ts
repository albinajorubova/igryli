import type { ExpoConfig } from "expo/config";

const production = process.env.APP_ENV === "production";
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:3001";
const webUrl = process.env.EXPO_PUBLIC_WEB_URL;
const androidPackage = process.env.ANDROID_PACKAGE ?? (production ? undefined : "com.sudoku.mobile.dev");
const webHost = webUrl?.startsWith("https://") ? new URL(webUrl).host : undefined;

if (production && (!apiUrl.startsWith("https://") || !webUrl?.startsWith("https://") || !androidPackage)) {
  throw new Error("Production builds require HTTPS API and web URLs and ANDROID_PACKAGE");
}

const config: ExpoConfig = {
  name: "Судоку",
  slug: "sudoku-mobile",
  version: "0.1.0",
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  scheme: "sudoku",
  android: {
    package: androidPackage,
    ...(webHost ? { intentFilters: [{
      action: "VIEW",
      autoVerify: true,
      data: [{ scheme: "https", host: webHost, pathPrefix: "/game/" }],
      category: ["BROWSABLE", "DEFAULT"],
    }] } : {}),
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
  },
  plugins: ["expo-router", "expo-secure-store", "expo-status-bar"],
  extra: { apiUrl, webUrl: webUrl ?? null },
};

export default config;
