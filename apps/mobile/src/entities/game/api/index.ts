import { useMemo } from "react";
import { useApiServer } from "../../../shared/config/api-server";
import { createGameStorage } from "../../../shared/storage/game-storage";
import { createGameClient } from "./game-client";

export function useGameServices() {
  const { origin, legacyOrigin } = useApiServer();
  return useMemo(() => ({
    origin,
    gameClient: createGameClient(origin),
    storage: createGameStorage(origin, legacyOrigin),
  }), [origin, legacyOrigin]);
}

export type GameServices = ReturnType<typeof useGameServices>;
