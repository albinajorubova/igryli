import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  boardsEqual,
  cloneBoard,
  EMPTY,
  findConflicts,
  isGivenCell,
  SIZE,
  type Board,
  type CellValue,
  type Difficulty,
  type GameDto,
  type CheckGameResult,
  type Position,
  type RoomSnapshot,
} from "@sudoku/shared";
import { gameApi } from "../api/game";
import { BoardSaveQueue } from "./board-save-queue";
import { cellView } from "./cell-view";
import { checkResultMessage, checkResultTone, type MessageTone } from "./check-result-message";
import { useGameClock } from "./game-clock";
import { MAX_LIVES, readLives, readPlaySettings, saveLives, savePlaySettings, type FeedbackMode, type PlayMode, type PlaySettings } from "./play-settings";
import { roomCredential, saveRoomCredential } from "./room-credential";

export type { FeedbackMode, PlayMode } from "./play-settings";

export const useGameStore = defineStore("game", () => {
  const game = ref<GameDto | null>(null);
  const room = ref<RoomSnapshot | null>(null);
  const selected = ref<Position | null>(null);
  const status = ref<"idle" | "loading" | "ready" | "error">("idle");
  const message = ref("");
  const messageTone = ref<MessageTone>("info");
  const saving = ref(false);
  const saveError = ref(false);
  const checking = ref(false);
  const resetting = ref(false);
  const feedbackMode = ref<FeedbackMode>("off");
  const showHints = ref(false);
  const feedback = ref<CheckGameResult | null>(null);
  const lives = ref(MAX_LIVES);
  const gameMode = ref<PlayMode>("relaxed");
  const clock = useGameClock(game, gameMode);
  const { startedAt, finishedAt, elapsedSeconds, remainingSeconds, timeExpired } = clock;
  let boardVersion = 0;
  let lifeEpoch = 0;
  let saver: BoardSaveQueue | null = null;
  let gameEpoch = 0;
  let activeSaveCalls = 0;
  let pendingResetVersion: number | null = null;
  const canEdit = computed(() => status.value === "ready" && !!game.value && !room.value && !game.value.isComplete && !timeExpired.value &&
    !(gameMode.value === "lives" && lives.value === 0) && !saveError.value && !checking.value && !resetting.value);

  function setMessage(text: string, tone: MessageTone = "info"): void {
    message.value = text;
    messageTone.value = tone;
  }

  function attachSaver(id: string): void {
    const epoch = ++gameEpoch;
    saver = new BoardSaveQueue(
      (board) => gameApi.save(id, board),
      (saved, board) => {
        if (epoch !== gameEpoch || game.value?.id !== id) return;
        const current = game.value;
        game.value = boardsEqual(current.board, board) ? saved : { ...saved, board: current.board, isComplete: current.isComplete };
      },
    );
    saveError.value = false;
    saving.value = false;
    activeSaveCalls = 0;
    pendingResetVersion = null;
  }

  function reportSaveError(): void {
    saveError.value = true;
    setMessage("Не удалось сохранить ход. Повторите сохранение или загрузите сохранённую сетку.", "error");
  }

  async function saveBoard(board: Board): Promise<boolean> {
    const queue = saver;
    if (!queue) return false;
    activeSaveCalls += 1;
    saving.value = true;
    try {
      await queue.enqueue(board);
      return true;
    } catch {
      if (saver === queue) reportSaveError();
      return false;
    } finally {
      if (saver === queue) {
        activeSaveCalls -= 1;
        saving.value = activeSaveCalls > 0;
      }
    }
  }

  const conflicts = computed(() =>
    game.value && gameMode.value === "lives" ? findConflicts(game.value.board) : [],
  );
  const markedCells = computed(() =>
    gameMode.value === "lives" || (feedbackMode.value === "check" && showHints.value)
      ? feedback.value
      : null,
  );
  const cells = computed(() => {
    const current = game.value;
    if (!current) return [];
    const state = { selected: selected.value, conflicts: conflicts.value, markedCells: markedCells.value };
    return current.board.map((row, rowIndex) => row.map((_, colIndex) =>
      cellView(current, { row: rowIndex, col: colIndex }, state),
    ));
  });

  async function start(difficulty: Difficulty, mode: PlayMode = "relaxed", selectedFeedback: FeedbackMode = "off", hints = false): Promise<string> {
    status.value = "loading";
    setMessage("");
    game.value = null;
    room.value = null;
    selected.value = null;
    saveError.value = false;
    checking.value = false;
    resetting.value = false;
    saver = null;
    const requestEpoch = ++gameEpoch;
    let created: GameDto;
    try {
      created = await gameApi.create(difficulty);
    } catch (error) {
      if (requestEpoch === gameEpoch) status.value = "error";
      throw error;
    }
    if (requestEpoch !== gameEpoch) return created.id;
    game.value = created;
    attachSaver(created.id);
    gameMode.value = mode;
    feedbackMode.value = mode === "lives" ? "always" : selectedFeedback;
    showHints.value = hints;
    clock.begin();
    persistPlaySettings();
    boardVersion += 1;
    lifeEpoch += 1;
    feedback.value = null;
    lives.value = MAX_LIVES;
    saveLives(created.id, lives.value);
    selected.value = null;
    status.value = "ready";
    if (mode === "lives") void inspect(cloneBoard(created.board), boardVersion);
    return created.id;
  }

  async function load(id: string): Promise<void> {
    status.value = "loading";
    setMessage("");
    game.value = null;
    room.value = null;
    selected.value = null;
    saveError.value = false;
    checking.value = false;
    resetting.value = false;
    saving.value = false;
    activeSaveCalls = 0;
    const requestEpoch = ++gameEpoch;
    saver = null;
    let loaded: GameDto | RoomSnapshot;
    try {
      const inviteToken = typeof window === "undefined" ? null : new URLSearchParams(window.location.hash.slice(1)).get("invite");
      const credential = roomCredential(id) ?? undefined;
      if (inviteToken) {
        const joined = await gameApi.join(id, inviteToken, credential);
        if ("playerCredential" in joined) saveRoomCredential(id, joined.playerCredential);
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      }
      loaded = await gameApi.get(id, roomCredential(id) ?? undefined);
    } catch (error) {
      if (requestEpoch !== gameEpoch) return;
      status.value = "error";
      setMessage("Не удалось загрузить игру. Попробуйте ещё раз.", "error");
      throw error;
    }
    if (requestEpoch !== gameEpoch) return;
    game.value = loaded;
    if ("mode" in loaded && loaded.mode === "duo") {
      room.value = loaded;
      selected.value = null;
      status.value = "ready";
      return;
    }
    attachSaver(id);
    const play = readPlaySettings(id, game.value.createdAt);
    gameMode.value = play.mode;
    feedbackMode.value = play.mode === "lives" ? "always" : play.feedback;
    showHints.value = play.hints;
    clock.restore(play.startedAt, play.finishedAt ?? (game.value.isComplete ? Date.parse(game.value.updatedAt) || Date.now() : null));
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
    if (!canEdit.value || !game.value || !selected.value) {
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
    setMessage("");
    const saved = await saveBoard(next);
    if (saved && gameMode.value === "lives" && version === boardVersion) {
      await inspect(next, version, position, value);
    }
  }

  async function reset(): Promise<void> {
    if (!game.value || room.value || resetting.value || checking.value || saveError.value) {
      return;
    }
    resetting.value = true;
    const epoch = gameEpoch;
    const next = cloneBoard(game.value.puzzle);
    game.value = { ...game.value, board: next, isComplete: false };
    pendingResetVersion = ++boardVersion;
    lifeEpoch += 1;
    feedback.value = null;
    setMessage("");
    const saved = await saveBoard(next);
    if (epoch !== gameEpoch) return;
    if (saved) finishPendingReset();
    resetting.value = false;
  }

  async function check(): Promise<void> {
    tickTime();
    if (!game.value || room.value || checking.value || resetting.value || saveError.value) {
      return;
    }
    if (timeExpired.value) {
      setMessage("Время вышло. Сбросьте игру, чтобы попробовать снова.", "error");
      return;
    }

    checking.value = true;
    const epoch = gameEpoch;
    const id = game.value.id;
    try {
      await saver?.flush();
    } catch {
      if (epoch === gameEpoch) {
        reportSaveError();
        checking.value = false;
      }
      return;
    }
    if (epoch !== gameEpoch || game.value?.id !== id) return;
    const version = boardVersion;
    let result: CheckGameResult;
    try {
      result = await gameApi.check(id, cloneBoard(game.value.board));
    } catch {
      if (epoch === gameEpoch) {
        setMessage("Не удалось проверить игру. Попробуйте ещё раз.", "error");
        checking.value = false;
      }
      return;
    }
    if (epoch !== gameEpoch) return;
    checking.value = false;
    if (!game.value || game.value.id !== id || version !== boardVersion) return;
    tickTime();
    if (timeExpired.value) return;
    feedback.value = gameMode.value === "lives" || (feedbackMode.value === "check" && showHints.value) ? result : null;

    if (result.isCorrect) {
      game.value = { ...game.value, isComplete: true };
      clock.finish();
      persistPlaySettings();
      setMessage(checkResultMessage(result), checkResultTone(result));
      return;
    }
    setMessage(checkResultMessage(result), checkResultTone(result));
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
        saveLives(id, lives.value);
        if (lives.value === 0) setMessage("Жизни закончились. Сбросьте игру, чтобы начать заново.", "error");
      }
      if (version === boardVersion) {
        feedback.value = result;
        if (result.isCorrect) {
          game.value = { ...game.value, isComplete: true };
          clock.finish();
          persistPlaySettings();
        }
      }
    } catch {
      if (epoch === lifeEpoch && version === boardVersion) setMessage("Не удалось проверить ход. Попробуйте ещё раз.", "error");
    }
  }

  function persistPlaySettings(): void {
    if (!game.value) return;
    const play: PlaySettings = { mode: gameMode.value, feedback: feedbackMode.value, hints: showHints.value, startedAt: startedAt.value, finishedAt: finishedAt.value };
    savePlaySettings(game.value.id, play);
  }

  function tickTime(): void {
    clock.tick();
    if (timeExpired.value) setMessage("Время вышло. Сбросьте игру, чтобы попробовать снова.", "error");
  }

  function resetSession(): void {
    if (!game.value) return;
    lives.value = MAX_LIVES;
    clock.begin();
    persistPlaySettings();
    saveLives(game.value.id, lives.value);
  }

  function finishPendingReset(): void {
    if (pendingResetVersion !== boardVersion) return;
    pendingResetVersion = null;
    resetSession();
  }

  function moveSelection(deltaRow: number, deltaCol: number): void {
    const current = selected.value ?? { row: 0, col: 0 };
    selected.value = {
      row: clamp(current.row + deltaRow, 0, SIZE - 1),
      col: clamp(current.col + deltaCol, 0, SIZE - 1),
    };
  }

  async function retrySave(): Promise<void> {
    const queue = saver;
    if (!queue || !saveError.value) return;
    saving.value = true;
    try {
      await queue.retry();
      if (queue !== saver) return;
      finishPendingReset();
      saveError.value = false;
      setMessage("Ход сохранён.", "success");
    } catch {
      if (queue === saver) reportSaveError();
    } finally {
      if (queue === saver) saving.value = false;
    }
  }

  async function reloadSaved(): Promise<void> {
    const id = game.value?.id;
    if (!id) return;
    try { await saver?.flush(); } catch { /* The user chose to discard the unsaved board. */ }
    await load(id);
  }

  return {
    game,
    room,
    selected,
    cells,
    status,
    message,
    messageTone,
    saving,
    saveError,
    checking,
    resetting,
    canEdit,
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
    retrySave,
    reloadSaved,
    moveSelection,
  };
});

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
