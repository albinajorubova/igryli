import {
  cellMoveAckSchema,
  checkGameResultSchema,
  duoCreateResponseSchema,
  gameViewResponseSchema,
  joinCredentialResponseSchema,
  joinGameResponseSchema,
  replayGameResponseSchema,
  roomLobbyCreateResponseSchema,
  roomLobbySchema,
  socketTicketResponseSchema,
  soloCreateResponseSchema,
  soloSnapshotSchema,
  type Board,
  type CellMoveCommand,
  type GameSettings,
  type RoomLobbyAction,
} from "@sudoku/shared";
import { createHttpClient } from "../../../shared/api/http";

export function createGameClient(baseUrl: string, fetcher: typeof fetch = fetch) {
  const http = createHttpClient(baseUrl, fetcher);
  const gamePath = (id: string) => `/api/games/${encodeURIComponent(id)}`;

  return {
    checkHealth() {
      return http.request("GET", "/health", {
        parse(value) {
          if (!value || typeof value !== "object" || !("ok" in value) || value.ok !== true) {
            throw new Error("Invalid health response");
          }
          return value.ok;
        },
      });
    },
    createSolo(settings: GameSettings, credential?: string) {
      return http.request("POST", "/api/games", soloCreateResponseSchema, { credential, body: { mode: "solo", settings, withCredential: true } });
    },
    createRoom(settings: GameSettings, credential?: string) {
      return http.request("POST", "/api/games", duoCreateResponseSchema, { credential, body: { mode: "duo", settings } });
    },
    replay(id: string, playerCredential?: string, credential?: string) {
      return http.request("POST", `${gamePath(id)}/replay`, replayGameResponseSchema, { credential, body: { playerCredential } });
    },
    get(id: string, credential?: string, history = false) {
      return http.request("GET", gamePath(id) + (history ? "?history=1" : ""), gameViewResponseSchema, { credential });
    },
    createLobby(credential?: string) {
      return http.request("POST", "/api/rooms", roomLobbyCreateResponseSchema, { credential, body: {} });
    },
    lobby(id: string, credential: string) {
      return http.request("GET", `/api/rooms/${encodeURIComponent(id)}`, roomLobbySchema, { credential });
    },
    lobbyAction(id: string, credential: string, action: RoomLobbyAction) {
      return http.request("POST", `/api/rooms/${encodeURIComponent(id)}/actions`, roomLobbySchema, { credential, body: action });
    },
    prepareJoin(id: string, inviteToken: string) {
      return http.request("POST", `${gamePath(id)}/join`, joinCredentialResponseSchema, { body: { inviteToken, intent: "prepare" } });
    },
    join(id: string, inviteToken: string, credential: string, accountToken?: string) {
      return http.request("POST", `${gamePath(id)}/join`, joinGameResponseSchema, { body: { inviteToken, intent: "confirm", accountToken }, credential });
    },
    saveSolo(id: string, board: Board, revision: number) {
      return http.request("PATCH", gamePath(id), soloSnapshotSchema, { body: { board, revision } });
    },
    checkSolo(id: string, board: Board) {
      return http.request("POST", `${gamePath(id)}/check`, checkGameResultSchema, { body: { board } });
    },
    checkRoom(id: string, credential: string) {
      return http.request("POST", `${gamePath(id)}/check`, checkGameResultSchema, { body: {}, credential });
    },
    move(id: string, command: CellMoveCommand, credential: string) {
      return http.request("PATCH", `${gamePath(id)}/cells`, cellMoveAckSchema, { body: command, credential });
    },
    socketTicket(id: string, credential: string) {
      return http.request("POST", `${gamePath(id)}/socket-ticket`, socketTicketResponseSchema, { body: {}, credential });
    },
    socketUrl(id: string) {
      const url = new URL(`${gamePath(id)}/live`, http.origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      return url.toString();
    },
  };
}
