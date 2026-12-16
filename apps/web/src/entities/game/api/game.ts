import { gameViewResponseSchema, joinCredentialResponseSchema, replayGameResponseSchema, roomLobbyCreateResponseSchema, roomLobbySchema, soloCreateResponseSchema, type Board, type CellMoveAck, type CellMoveCommand, type CheckGameResult, type DuoCreateResponse, type GameDto, type GameSettings, type JoinGameResponse, type RoomLobbyAction, type SocketTicketResponse } from "@sudoku/shared";
import { http } from "@/shared/api/http";
import { readAccountToken } from "@/shared/api/account-session";

function accountHeaders() {
  const token = readAccountToken();
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

export const gameApi = {
  create(settings: GameSettings) {
    return http.post("/api/games", { mode: "solo", settings, withCredential: true }, { headers: accountHeaders() })
      .then((res) => soloCreateResponseSchema.parse(res.data));
  },

  createDuo(settings: GameSettings) {
    return http.post<DuoCreateResponse>("/api/games", { mode: "duo", settings }, { headers: accountHeaders() }).then((res) => res.data);
  },

  replay(id: string, playerCredential?: string) {
    return http.post(`/api/games/${encodeURIComponent(id)}/replay`, { playerCredential }, { headers: accountHeaders() })
      .then((res) => replayGameResponseSchema.parse(res.data));
  },

  get(id: string, credential?: string, history = false) {
    return http.get(`/api/games/${encodeURIComponent(id)}`, {
      headers: credential ? { Authorization: `Bearer ${credential}` } : undefined,
      params: history ? { history: 1 } : undefined,
    }).then(({ data }) => gameViewResponseSchema.parse(data));
  },
  createLobby() {
    return http.post("/api/rooms", {}, { headers: accountHeaders() }).then(({ data }) => roomLobbyCreateResponseSchema.parse(data));
  },
  lobby(id: string, credential?: string) {
    return http.get(`/api/rooms/${encodeURIComponent(id)}`, { headers: credential ? { Authorization: `Bearer ${credential}` } : undefined })
      .then(({ data }) => roomLobbySchema.parse(data));
  },
  lobbyAction(id: string, credential: string, action: RoomLobbyAction) {
    return http.post(`/api/rooms/${encodeURIComponent(id)}/actions`, action, { headers: { Authorization: `Bearer ${credential}` } })
      .then(({ data }) => roomLobbySchema.parse(data));
  },

  prepareJoin(id: string, inviteToken: string) {
    return http.post(`/api/games/${id}/join`, { inviteToken, intent: "prepare" })
      .then((res) => joinCredentialResponseSchema.parse(res.data));
  },

  join(id: string, inviteToken: string, credential: string) {
    return http.post<JoinGameResponse>(`/api/games/${id}/join`, { inviteToken, intent: "confirm", accountToken: readAccountToken() }, {
      headers: { Authorization: `Bearer ${credential}` },
    }).then((res) => res.data);
  },

  save(id: string, board: Board, revision: number) {
    return http.patch<GameDto>(`/api/games/${id}`, { board, revision }).then((res) => res.data);
  },

  check(id: string, board: Board) {
    return http.post<CheckGameResult>(`/api/games/${id}/check`, { board }).then((res) => res.data);
  },

  checkRoom(id: string, credential: string) {
    return http.post<CheckGameResult>(`/api/games/${id}/check`, {}, { headers: { Authorization: `Bearer ${credential}` } }).then((res) => res.data);
  },

  move(id: string, command: CellMoveCommand, credential: string) {
    return http.patch<CellMoveAck>(`/api/games/${id}/cells`, command, { headers: { Authorization: `Bearer ${credential}` } }).then((res) => res.data);
  },

  socketTicket(id: string, credential: string) {
    return http.post<SocketTicketResponse>(`/api/games/${id}/socket-ticket`, {}, {
      headers: { Authorization: `Bearer ${credential}` },
    }).then((res) => res.data);
  },
};

export function roomSocketUrl(id: string): string {
  const base = new URL(http.defaults.baseURL ?? "http://localhost:3001", window.location.href);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = `/api/games/${encodeURIComponent(id)}/live`;
  base.search = "";
  base.hash = "";
  return base.toString();
}
