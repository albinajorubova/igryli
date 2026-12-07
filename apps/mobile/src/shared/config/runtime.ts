import Constants from "expo-constants";

const apiUrl: unknown = Constants.expoConfig?.extra?.apiUrl;
if (typeof apiUrl !== "string") throw new Error("EXPO_PUBLIC_API_URL is required");

export const mobileApiUrl = apiUrl;
const webUrl: unknown = Constants.expoConfig?.extra?.webUrl;
export const mobileWebUrl = typeof webUrl === "string" && webUrl.startsWith("https://") ? webUrl : null;
