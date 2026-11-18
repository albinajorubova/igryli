import type { Difficulty } from "@sudoku/shared";
import type { PlayMode } from "../model/play-settings";

const difficultyLabels: Record<Difficulty, string> = {
  easy: "Легко",
  medium: "Средне",
  hard: "Сложно",
};

const modeLabels: Record<PlayMode, string> = {
  relaxed: "По вайбу",
  timed: "На время",
  lives: "На жизни",
};

export function difficultyLabel(difficulty: Difficulty): string {
  return difficultyLabels[difficulty];
}

export function gameModeLabel(mode: PlayMode): string {
  return modeLabels[mode];
}

export function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function gameTimeLabel(mode: PlayMode, elapsedSeconds: number, remainingSeconds: number): string {
  return `${mode === "timed" ? "Осталось" : "Время игры"}: ${formatTime(mode === "timed" ? remainingSeconds : elapsedSeconds)}`;
}
