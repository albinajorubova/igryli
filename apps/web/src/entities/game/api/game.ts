import type { Board, CheckGameResult, Difficulty, GameDto } from "@sudoku/shared";
import { http } from "@/shared/api/http";

export const gameApi = {
  create(difficulty: Difficulty) {
    return http.post<GameDto>("/api/games", { difficulty, mode: "solo" }).then((res) => res.data);
  },

  get(id: string) {
    return http.get<GameDto>(`/api/games/${id}`).then((res) => res.data);
  },

  save(id: string, board: Board) {
    return http.patch<GameDto>(`/api/games/${id}`, { board }).then((res) => res.data);
  },

  check(id: string, board: Board) {
    return http.post<CheckGameResult>(`/api/games/${id}/check`, { board }).then((res) => res.data);
  },
};
