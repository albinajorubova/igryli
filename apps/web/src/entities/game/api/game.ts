import type { Board, CheckGameResult, Difficulty, DuoCreateResponse, GameDto, GameSnapshot, JoinGameResponse } from "@sudoku/shared";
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
};
