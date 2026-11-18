export type FeedbackMode = "off" | "always" | "check";
export type PlayMode = "relaxed" | "timed" | "lives";
export const MAX_LIVES = 3;

export type PlaySettings = {
  mode: PlayMode;
  feedback: FeedbackMode;
  hints: boolean;
  startedAt: number;
  finishedAt: number | null;
};

export function readPlaySettings(id: string, createdAt: string): PlaySettings {
  const fallback: PlaySettings = { mode: "relaxed", feedback: "off", hints: false, startedAt: Date.parse(createdAt) || Date.now(), finishedAt: null };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(`sudoku-play-${id}`) ?? "null");
    if (raw && typeof raw === "object") {
      const value = raw as Partial<PlaySettings>;
      if (["relaxed", "timed", "lives"].includes(String(value.mode)) &&
        ["off", "always", "check"].includes(String(value.feedback)) &&
        typeof value.hints === "boolean" && Number.isFinite(value.startedAt) &&
        (value.finishedAt === null || Number.isFinite(value.finishedAt))) return value as PlaySettings;
    }
  } catch { /* Storage can be unavailable. */ }
  return fallback;
}

export function savePlaySettings(id: string, settings: PlaySettings): void {
  try { localStorage.setItem(`sudoku-play-${id}`, JSON.stringify(settings)); } catch { /* Storage can be unavailable. */ }
}

export function readLives(id: string): number {
  try {
    const saved = localStorage.getItem(`sudoku-lives-${id}`);
    if (saved === null) return MAX_LIVES;
    const value = Number(saved);
    if (Number.isInteger(value) && value >= 0 && value <= MAX_LIVES) return value;
  } catch { /* Storage can be unavailable. */ }
  return MAX_LIVES;
}

export function saveLives(id: string, lives: number): void {
  try { localStorage.setItem(`sudoku-lives-${id}`, String(lives)); } catch { /* Storage can be unavailable. */ }
}
