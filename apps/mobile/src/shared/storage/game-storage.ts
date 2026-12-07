import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { gameSettingsSchema, MAX_LIVES, type GameSettings } from "@sudoku/shared";

export type StorageRead<T> = { status: "ready"; value: T | null } | { status: "error" };
const lastGameKey = "sudoku:last-game-id";
const playerKey = (id: string) => `sudoku-player-${id}`;
const inviteKey = (id: string) => `sudoku-invite-${id}`;
const soloStateKey = (id: string) => `sudoku-solo-${id}`;

export type SoloLocalState = { settings: GameSettings; startedAt: number; remainingLives: number };

export async function readLastGameId(): Promise<StorageRead<string>> {
  try {
    return { status: "ready", value: await AsyncStorage.getItem(lastGameKey) };
  } catch {
    return { status: "error" };
  }
}

export async function saveLastGameId(id: string): Promise<void> {
  await AsyncStorage.setItem(lastGameKey, id);
}

export async function readSoloLocalState(id: string): Promise<StorageRead<SoloLocalState>> {
  try {
    const raw = await AsyncStorage.getItem(soloStateKey(id));
    if (!raw) return { status: "ready", value: null };
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return { status: "ready", value: null };
    const state = value as Record<string, unknown>;
    const settings = gameSettingsSchema.safeParse(state.settings);
    if (!settings.success || typeof state.startedAt !== "number" || !Number.isFinite(state.startedAt) ||
      typeof state.remainingLives !== "number" || !Number.isInteger(state.remainingLives) ||
      state.remainingLives < 0 || state.remainingLives > MAX_LIVES) return { status: "ready", value: null };
    return { status: "ready", value: { settings: settings.data, startedAt: state.startedAt, remainingLives: state.remainingLives } };
  } catch {
    return { status: "error" };
  }
}

export async function saveSoloLocalState(id: string, state: SoloLocalState): Promise<void> {
  await AsyncStorage.setItem(soloStateKey(id), JSON.stringify(state));
}

export async function readRoomCredential(id: string): Promise<StorageRead<string>> {
  try {
    return { status: "ready", value: await SecureStore.getItemAsync(playerKey(id)) };
  } catch {
    return { status: "error" };
  }
}

export async function saveRoomCredential(id: string, credential: string): Promise<void> {
  await SecureStore.setItemAsync(playerKey(id), credential);
}

export async function readRoomInvite(id: string): Promise<StorageRead<string>> {
  try {
    return { status: "ready", value: await SecureStore.getItemAsync(inviteKey(id)) };
  } catch {
    return { status: "error" };
  }
}

export async function saveRoomInvite(id: string, token: string): Promise<void> {
  await SecureStore.setItemAsync(inviteKey(id), token);
}
