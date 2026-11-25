import type { Board, CellMoveAck, CellMoveCommand, CheckGameResult, Difficulty, DuoCreateResponse, GameDto, GameSnapshot, JoinGameResponse, SocketTicketResponse } from "@sudoku/shared";
import { http } from "@/shared/api/http";

export const gameApi = {
  create(difficulty: Difficulty) {
    return http.post<GameDto>("/api/games", { difficulty, mode: "solo" }).then((res) => res.data);
  },

  createDuo(difficulty: Difficulty) {
    return http.post<DuoCreateResponse>("/api/games", { difficulty, mode: "duo" }).then((res) => res.data);
  },

  get(id: string, credential?: string) {
    return http.get<GameSnapshot>(`/api/games/${id}`, {
      headers: credential ? { Authorization: `Bearer ${credential}` } : undefined,
    }).then((res) => res.data);
  },

  join(id: string, inviteToken: string, credential?: string) {
    return http.post<JoinGameResponse>(`/api/games/${id}/join`, { inviteToken }, {
      headers: credential ? { Authorization: `Bearer ${credential}` } : undefined,
    }).then((res) => res.data);
  },

  save(id: string, board: Board) {
    return http.patch<GameDto>(`/api/games/${id}`, { board }).then((res) => res.data);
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
    return http.post<SocketTicketResponse>(`/api/games/${id}/socket-ticket`, {}, { headers: { Authorization: `Bearer ${credential}` } }).then((res) => res.data);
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
