import { mobileApiUrl } from "../../../shared/config/runtime";
import { createGameClient } from "./game-client";

export const gameClient = createGameClient(mobileApiUrl);
