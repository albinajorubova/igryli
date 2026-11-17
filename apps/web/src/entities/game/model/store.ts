import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  cloneBoard,
  EMPTY,
  findConflicts,
  isGivenCell,
  SIZE,
  timeLimitSeconds,
  type Board,
  type CellValue,
  type Difficulty,
  type GameDto,
  type CheckGameResult,
  type Position,
} from "@sudoku/shared";
import { gameApi } from "@/shared/api/game";

export type FeedbackMode = "off" | "always" | "check";
export type GameMode = "relaxed" | "timed" | "lives";
const MAX_LIVES = 3;
type PlaySettings = { mode: GameMode; feedback: FeedbackMode; hints: boolean; startedAt: number; finishedAt: number | null };

function readPlaySettings(id: string, createdAt: string): PlaySettings {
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

export const useGameStore = defineStore("game", () => {
  const game = ref<GameDto | null>(null);
  const selected = ref<Position | null>(null);
  const status = ref<"idle" | "loading" | "ready" | "error">("idle");
  const message = ref("");
  const saving = ref(false);
  const feedbackMode = ref<FeedbackMode>("off");
  const showHints = ref(false);
  const feedback = ref<CheckGameResult | null>(null);
  const lives = ref(MAX_LIVES);
  const gameMode = ref<GameMode>("relaxed");
  const startedAt = ref(Date.now());
  const finishedAt = ref<number | null>(null);
  const now = ref(Date.now());
  const elapsedSeconds = computed(() => Math.max(0, Math.floor(((finishedAt.value ?? now.value) - startedAt.value) / 1000)));
  const remainingSeconds = computed(() => game.value ? Math.max(0, timeLimitSeconds(game.value.difficulty) - elapsedSeconds.value) : 0);
  const timeExpired = computed(() => gameMode.value === "timed" && remainingSeconds.value === 0 && !game.value?.isComplete);
  let boardVersion = 0;
  let lifeEpoch = 0;
  let pendingBoard: Board | null = null;

  const conflicts = computed(() =>
    game.value && gameMode.value === "lives" ? findConflicts(game.value.board) : [],
  );
  const markedCells = computed(() =>
    gameMode.value === "lives" || (feedbackMode.value === "check" && showHints.value)
      ? feedback.value
      : null,
  );
  const selectedValue = computed(() => {
    if (!game.value || !selected.value) {
      return EMPTY;
    }
    return game.value.board[selected.value.row][selected.value.col];
  });

  async function start(difficulty: Difficulty, mode: GameMode = "relaxed", selectedFeedback: FeedbackMode = "off", hints = false): Promise<string> {
    status.value = "loading";
    message.value = "";
    const created = await gameApi.create(difficulty);
    game.value = created;
    gameMode.value = mode;
    feedbackMode.value = mode === "lives" ? "always" : selectedFeedback;
    showHints.value = hints;
    startedAt.value = Date.now();
    finishedAt.value = null;
    now.value = startedAt.value;
    savePlaySettings();
    boardVersion += 1;
    lifeEpoch += 1;
    feedback.value = null;
    lives.value = MAX_LIVES;
    saveLives(created.id);
    selected.value = null;
    status.value = "ready";
    if (mode === "lives") void inspect(cloneBoard(created.board), boardVersion);
    return created.id;
  }

  async function load(id: string): Promise<void> {
    status.value = "loading";
    message.value = "";
    game.value = await gameApi.get(id);
    const play = readPlaySettings(id, game.value.createdAt);
    gameMode.value = play.mode;
    feedbackMode.value = play.mode === "lives" ? "always" : play.feedback;
    showHints.value = play.hints;
    startedAt.value = play.startedAt;
    finishedAt.value = play.finishedAt ?? (game.value.isComplete ? Date.parse(game.value.updatedAt) || Date.now() : null);
    now.value = Date.now();
    boardVersion += 1;
    lifeEpoch += 1;
    feedback.value = null;
    lives.value = readLives(id);
    selected.value = null;
    status.value = "ready";
    if (gameMode.value === "lives" && game.value) void inspect(cloneBoard(game.value.board), boardVersion);
  }

  function select(position: Position): void {
    selected.value = position;
  }

  async function setValue(value: CellValue): Promise<void> {
    tickTime();
    if (!game.value || !selected.value || game.value.isComplete || timeExpired.value || (gameMode.value === "lives" && lives.value === 0)) {
      return;
    }
    if (isGivenCell(game.value.puzzle, selected.value.row, selected.value.col)) {
      return;
    }

    const position = { ...selected.value };
    if (game.value.board[position.row][position.col] === value) return;
    const next = cloneBoard(game.value.board);
    next[position.row][position.col] = value;
    game.value = { ...game.value, board: next };
    const version = ++boardVersion;
    feedback.value = null;
    message.value = "";
    const saved = persist(next);
    if (gameMode.value === "lives") {
      void inspect(next, version, position, value);
    }
    await saved;
  }

  async function reset(): Promise<void> {
    if (!game.value) {
      return;
    }
    const next = cloneBoard(game.value.puzzle);
    game.value = { ...game.value, board: next, isComplete: false };
    boardVersion += 1;
    lifeEpoch += 1;
    feedback.value = null;
    lives.value = MAX_LIVES;
    startedAt.value = Date.now();
    finishedAt.value = null;
    now.value = startedAt.value;
    savePlaySettings();
    saveLives(game.value.id);
    message.value = "";
    await persist(next);
  }

  async function check(): Promise<void> {
    tickTime();
    if (!game.value) {
      return;
    }
    if (timeExpired.value) {
      message.value = "Время вышло. Сбросьте игру, чтобы попробовать снова.";
      return;
    }

    const version = boardVersion;
    const id = game.value.id;
    let result: CheckGameResult;
    try {
      result = await gameApi.check(id, cloneBoard(game.value.board));
    } catch {
      message.value = "Не удалось проверить игру. Попробуйте ещё раз.";
      return;
    }
    if (!game.value || game.value.id !== id || version !== boardVersion) return;
    tickTime();
    if (timeExpired.value) return;
    feedback.value = gameMode.value === "lives" || (feedbackMode.value === "check" && showHints.value) ? result : null;

    if (result.isCorrect) {
      game.value = { ...game.value, isComplete: true };
      finishedAt.value = Date.now();
      savePlaySettings();
      message.value = "Готово. Сетка собрана верно.";
      return;
    }

    if (result.hasConflicts) {
      message.value = "Есть повторы в строке, столбце или квадрате.";
      return;
    }

    if (result.incorrectCells.length > 0) {
      message.value = "Есть неверные цифры.";
      return;
    }

    if (!result.isComplete) {
      message.value = "Введённые цифры верны, но ещё есть пустые клетки.";
      return;
    }

    message.value = "Сетка заполнена, но решение неверное.";
  }

  async function inspect(board: Board, version: number, position?: Position, value?: CellValue): Promise<void> {
    if (!game.value) return;
    const id = game.value.id;
    const epoch = lifeEpoch;
    try {
      const result = await gameApi.check(id, board);
      if (!game.value || game.value.id !== id || gameMode.value !== "lives" || epoch !== lifeEpoch) return;
      if (position && value !== EMPTY && result.incorrectCells.some((cell) => cell.row === position.row && cell.col === position.col)) {
        lives.value = Math.max(0, lives.value - 1);
        saveLives(id);
        if (lives.value === 0) message.value = "Жизни закончились. Сбросьте игру, чтобы начать заново.";
      }
      if (version === boardVersion) {
        feedback.value = result;
        if (result.isCorrect) {
          game.value = { ...game.value, isComplete: true };
          finishedAt.value = Date.now();
          savePlaySettings();
        }
      }
    } catch {
      if (version === boardVersion) message.value = "Не удалось проверить ход. Попробуйте ещё раз.";
    }
  }

  function savePlaySettings(): void {
    if (!game.value) return;
    const play: PlaySettings = { mode: gameMode.value, feedback: feedbackMode.value, hints: showHints.value, startedAt: startedAt.value, finishedAt: finishedAt.value };
    try { localStorage.setItem(`sudoku-play-${game.value.id}`, JSON.stringify(play)); } catch { /* Storage can be unavailable. */ }
  }

  function tickTime(): void {
    now.value = Date.now();
    if (timeExpired.value) message.value = "Время вышло. Сбросьте игру, чтобы попробовать снова.";
  }

  function saveLives(id: string): void {
    try { localStorage.setItem(`sudoku-lives-${id}`, String(lives.value)); } catch { /* Storage can be unavailable. */ }
  }

  function readLives(id: string): number {
    try {
      const saved = localStorage.getItem(`sudoku-lives-${id}`);
      if (saved === null) return MAX_LIVES;
      const value = Number(saved);
      if (Number.isInteger(value) && value >= 0 && value <= MAX_LIVES) return value;
    } catch { /* Storage can be unavailable. */ }
    return MAX_LIVES;
  }

  function moveSelection(deltaRow: number, deltaCol: number): void {
    const current = selected.value ?? { row: 0, col: 0 };
    selected.value = {
      row: clamp(current.row + deltaRow, 0, SIZE - 1),
      col: clamp(current.col + deltaCol, 0, SIZE - 1),
    };
  }

  async function persist(board: Board): Promise<void> {
    pendingBoard = board;
    if (saving.value) {
      return;
    }

    saving.value = true;
    try {
      while (pendingBoard && game.value) {
        const toSave = pendingBoard;
        pendingBoard = null;
        const id = game.value.id;
        const saved = await gameApi.save(id, toSave);
        if (game.value?.id === id) {
          game.value = { ...saved, board: pendingBoard ?? toSave };
        }
      }
    } finally {
      saving.value = false;
    }
  }

  return {
    game,
    selected,
    selectedValue,
    status,
    message,
    conflicts,
    markedCells,
    feedbackMode,
    showHints,
    lives,
    gameMode,
    elapsedSeconds,
    remainingSeconds,
    timeExpired,
    tickTime,
    start,
    load,
    select,
    setValue,
    reset,
    check,
    moveSelection,
  };
});

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
