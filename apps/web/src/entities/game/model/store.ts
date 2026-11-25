import { defineStore } from "pinia";
import axios from "axios";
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
  type SocketEvent,
  type PlayerSeat,
  staleCellResponseSchema,
} from "@sudoku/shared";
import { gameApi } from "../api/game";
import { BoardSaveQueue } from "./board-save-queue";
import { cellView } from "./cell-view";
import { checkResultMessage, checkResultTone, type MessageTone } from "./check-result-message";
import { useGameClock } from "./game-clock";
import { MAX_LIVES, readLives, readPlaySettings, saveLives, savePlaySettings, type FeedbackMode, type PlayMode, type PlaySettings } from "./play-settings";
import { roomCredential, saveRoomCredential } from "./room-credential";
import { RoomLive, type RoomConnectionState } from "./room-live";
import { applyCommittedCell } from "./room-revision";

export type { FeedbackMode, PlayMode } from "./play-settings";

export const useGameStore = defineStore("game", () => {
  const game = ref<GameDto | null>(null);
  const room = ref<RoomSnapshot | null>(null);
  const roomConnection = ref<RoomConnectionState>("disconnected");
  const connectedSeats = ref<PlayerSeat[]>([]);
  const roomPending = ref(false);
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
  let live: RoomLive | null = null;
  let resyncing = false;
  const canEdit = computed(() => status.value === "ready" && !!game.value && !game.value.isComplete &&
    (room.value ? roomConnection.value === "ready" && !roomPending.value : !timeExpired.value && !(gameMode.value === "lives" && lives.value === 0)) &&
    !saveError.value && !checking.value && !resetting.value);

  function stopRoomLive(): void {
    live?.stop();
    live = null;
    connectedSeats.value = [];
    roomConnection.value = "disconnected";
    roomPending.value = false;
  }

  function setRoom(snapshot: RoomSnapshot): void {
    room.value = snapshot;
    game.value = snapshot;
  }

  async function resyncRoom(): Promise<void> {
    if (!room.value || resyncing) return;
    resyncing = true;
    roomConnection.value = "syncing";
    const id = room.value.id;
    const epoch = gameEpoch;
    try {
      const loaded = await gameApi.get(id, roomCredential(id) ?? undefined);
      if (epoch === gameEpoch && loaded.mode === "duo" && room.value?.id === id) {
        if (loaded.revision >= room.value.revision) setRoom(loaded);
        if (live && roomConnection.value === "syncing") roomConnection.value = "ready";
      }
    } catch {
      if (epoch === gameEpoch) {
        setMessage("Не удалось синхронизировать комнату. Повторяем подключение.", "error");
        live?.reconnect();
      }
    } finally {
      resyncing = false;
    }
  }

  function onRoomEvent(event: SocketEvent): void {
    if (!room.value) return;
    if (event.type === "room.snapshot") {
      if (event.snapshot.revision >= room.value.revision) setRoom(event.snapshot);
      connectedSeats.value = event.connectedSeats;
    } else if (event.type === "cell.changed") {
      const applied = applyCommittedCell(room.value, event);
      if (applied.kind === "gap") void resyncRoom();
      else if (applied.kind === "applied") setRoom(applied.room);
    } else if (event.type === "game.completed") {
      if (event.revision === room.value.revision) setRoom({ ...room.value, isComplete: true });
      else if (event.revision > room.value.revision) void resyncRoom();
    } else {
      connectedSeats.value = event.connected
        ? [...new Set([...connectedSeats.value, event.seat])].sort()
        : connectedSeats.value.filter((seat) => seat !== event.seat);
      if (event.connected && !room.value.players.some((player) => player.seat === event.seat)) void resyncRoom();
    }
  }

  function startRoomLive(id: string): void {
    const credential = roomCredential(id);
    if (!credential || typeof WebSocket === "undefined") return;
    live = new RoomLive(id, credential, (state) => { roomConnection.value = state; }, onRoomEvent);
    live.start();
  }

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
    stopRoomLive();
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
    stopRoomLive();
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
      setRoom(loaded);
      selected.value = null;
      status.value = "ready";
      startRoomLive(id);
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
    if (!room.value) tickTime();
    if (!canEdit.value || !game.value || !selected.value) {
      return;
    }
    if (isGivenCell(game.value.puzzle, selected.value.row, selected.value.col)) {
      return;
    }

    const position = { ...selected.value };
    if (game.value.board[position.row][position.col] === value) return;
    if (room.value) {
      const currentRoom = room.value;
      const epoch = gameEpoch;
      const credential = roomCredential(currentRoom.id);
      if (!credential) return;
      roomPending.value = true;
      setMessage("Сохраняем ход…");
      try {
        const ack = await gameApi.move(currentRoom.id, {
          ...position, value, expectedValue: currentRoom.board[position.row][position.col], mutationId: crypto.randomUUID(),
        }, credential);
        if (epoch !== gameEpoch || room.value?.id !== currentRoom.id) return;
        const applied = applyCommittedCell(room.value, ack);
        if (applied.kind === "applied") setRoom(applied.room);
        else if (applied.kind === "gap") await resyncRoom();
        setMessage(ack.isComplete ? "Сетка решена." : "Ход сохранён.", ack.isComplete ? "success" : "info");
      } catch (error) {
        if (epoch !== gameEpoch || room.value?.id !== currentRoom.id) return;
        const stale = axios.isAxiosError(error) ? staleCellResponseSchema.safeParse(error.response?.data) : null;
        if (stale?.success) {
          if (stale.data.snapshot.revision >= room.value.revision) setRoom(stale.data.snapshot);
          setMessage("Клетка уже изменена другим игроком. Показано сохранённое значение.", "error");
        } else {
          await resyncRoom();
          setMessage("Не удалось сохранить ход. Сетка обновлена с сервера.", "error");
        }
      } finally {
        if (epoch === gameEpoch) roomPending.value = false;
      }
      return;
    }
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
    if (room.value) {
      if (!canEdit.value || checking.value) return;
      checking.value = true;
      try {
        const credential = roomCredential(room.value.id);
        if (!credential) return;
        const result = await gameApi.checkRoom(room.value.id, credential);
        setMessage(checkResultMessage(result), checkResultTone(result));
      } catch {
        setMessage("Не удалось проверить игру. Попробуйте ещё раз.", "error");
      } finally {
        checking.value = false;
      }
      return;
    }
    tickTime();
    if (!game.value || checking.value || resetting.value || saveError.value) {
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
    roomConnection,
    connectedSeats,
    roomPending,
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
    stopRoomLive,
    moveSelection,
  };
});

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
