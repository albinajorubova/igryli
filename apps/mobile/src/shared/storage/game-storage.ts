import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { gameSettingsSchema, MAX_LIVES, type GameSettings } from "@sudoku/shared";

import { gameStorageKey } from "../config/server-address";

export type StorageRead<T> = { status: "ready"; value: T | null } | { status: "error" };
export type SoloLocalState = { settings: GameSettings; startedAt: number; remainingLives: number };

export function createGameStorage(origin: string, legacyOrigin: string | null) {
  const key = (name: string) => gameStorageKey(name, origin, legacyOrigin);
  const lastGameKey = key("sudoku:last-game-id");
  const playerKey = (id: string) => key(`sudoku-player-${id}`);
  const inviteKey = (id: string) => key(`sudoku-invite-${id}`);
  const soloStateKey = (id: string) => key(`sudoku-solo-${id}`);
  const soloPlayerKey = (id: string) => key(`sudoku-solo-player-${id}`);

  async function readLastGameId(): Promise<StorageRead<string>> {
    try {
      return { status: "ready", value: await AsyncStorage.getItem(lastGameKey) };
    } catch {
      return { status: "error" };
    }
  }

  async function saveLastGameId(id: string): Promise<void> {
    await AsyncStorage.setItem(lastGameKey, id);
  }

  async function readSoloLocalState(id: string): Promise<StorageRead<SoloLocalState>> {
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

  async function saveSoloLocalState(id: string, state: SoloLocalState): Promise<void> {
    await AsyncStorage.setItem(soloStateKey(id), JSON.stringify(state));
  }

  async function readRoomCredential(id: string): Promise<StorageRead<string>> {
    try {
      return { status: "ready", value: await SecureStore.getItemAsync(playerKey(id)) };
    } catch {
      return { status: "error" };
    }
  }

  async function saveRoomCredential(id: string, credential: string): Promise<void> {
    await SecureStore.setItemAsync(playerKey(id), credential);
  }

  function saveSoloCredential(id: string, credential: string): Promise<void> {
    return SecureStore.setItemAsync(soloPlayerKey(id), credential);
  }

  async function readRoomInvite(id: string): Promise<StorageRead<string>> {
    try {
      return { status: "ready", value: await SecureStore.getItemAsync(inviteKey(id)) };
    } catch {
      return { status: "error" };
    }
  }

  async function saveRoomInvite(id: string, token: string): Promise<void> {
    await SecureStore.setItemAsync(inviteKey(id), token);
  }

  return { readLastGameId, saveLastGameId, readSoloLocalState, saveSoloLocalState,
    readRoomCredential, saveRoomCredential, readRoomInvite, saveRoomInvite, saveSoloCredential };
}
