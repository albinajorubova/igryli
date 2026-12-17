import { defineStore } from "pinia";
import axios from "axios";
import { computed, ref } from "vue";
import {
  boardsEqual,
  cloneBoard,
  EMPTY,
  findConflicts,
  gameSettingsSchema,
  isGivenCell,
  SIZE,
  type Board,
  type CellValue,
  type GameSettingsInput,
  type GameDto,
  type CheckGameResult,
  type Position,
  type RoomSnapshot,
  type GameView,
  type RoomLobby,
} from "@sudoku/shared";
import { gameApi } from "../api/game";
import { BoardSaveQueue } from "./board-save-queue";
import { cellView } from "./cell-view";
import { checkResultMessage, checkResultTone, type MessageTone } from "./check-result-message";
import { useGameClock } from "./game-clock";
import { MAX_LIVES, readLives, readPlaySettings, saveLives, savePlaySettings, type FeedbackMode, type PlayMode, type PlaySettings } from "./play-settings";
import { roomCredential, roomAccessToken, saveRoomCredential, saveRoomInvite } from "./room-credential";
import { readAccountToken } from "@/shared/api/account-session";
import { saveSoloCredential } from "./solo-credential";
import { permanentRoomFailure } from "./room-live";
import { useRoomSession } from "./room-session";

export type { FeedbackMode, PlayMode } from "./play-settings";

export const useGameStore = defineStore("game", () => {
  const solo = ref<GameDto | null>(null);
  const room = ref<RoomSnapshot | null>(null);
  const lobby = ref<RoomLobby | null>(null);
  const game = computed<GameDto | null>(() => room.value ?? solo.value);
  const selected = ref<Position | null>(null);
  const status = ref<"idle" | "loading" | "ready" | "error">("idle");
  const message = ref("");
  const messageTone = ref<MessageTone>("info");
  const saving = ref(false);
  const saveFailure = ref<"stale_board" | "save_failed" | null>(null);
  const saveError = computed(() => saveFailure.value !== null);
  const saveConflict = computed(() => saveFailure.value === "stale_board");
  const checkingBoard = ref(false);
  const checkingMove = ref(false);
  const checking = computed(() => checkingBoard.value || checkingMove.value);
  const resetting = ref(false);
  const pendingSoloSave = computed(() => saving.value || checkingMove.value || resetting.value);
  const feedbackMode = ref<FeedbackMode>("off");
  const showHints = ref(false);
  const feedback = ref<CheckGameResult | null>(null);
  const lives = ref(MAX_LIVES);
  const playMode = ref<PlayMode>("relaxed");
  const clock = useGameClock(game, playMode);
  const { startedAt, finishedAt, elapsedSeconds, remainingSeconds, timeExpired } = clock;
  let boardVersion = 0;
  let lifeEpoch = 0;
  let saver: BoardSaveQueue | null = null;
  let gameEpoch = 0;
  let activeSaveCalls = 0;
  let pendingResetVersion: number | null = null;
  let pendingLifeFeedback: { result: CheckGameResult; position: Position } | null = null;
  const canEdit = computed(() => status.value === "ready" && !!game.value && !game.value.isComplete &&
    (!room.value || roomConnection.value === "ready" && !roomPending.value) &&
    !timeExpired.value && !(playMode.value === "lives" && lives.value === 0) &&
    !saveError.value && !checking.value && !resetting.value);

  function setRoom(snapshot: RoomSnapshot): void {
    if (room.value && room.value.id !== snapshot.id) {
      roomMoves.value = [];
      selected.value = null;
      checkingBoard.value = false;
      setMessage("");
    }
    const changed = room.value?.id !== snapshot.id || room.value.revision !== snapshot.revision;
    room.value = snapshot;
    playMode.value = snapshot.settings.playMode;
    feedbackMode.value = snapshot.settings.feedbackMode;
    showHints.value = snapshot.settings.hints;
    lives.value = snapshot.remainingLives;
    clock.restore(Date.parse(snapshot.createdAt), snapshot.isComplete ? Date.parse(snapshot.updatedAt) : null);
    if (changed) {
      feedback.value = null;
      if (snapshot.settings.playMode === "lives") void inspectRoom(snapshot.id, snapshot.revision);
    }
  }

  async function inspectRoom(id: string, revision: number): Promise<void> {
    const credential = roomAccessToken(room.value?.roomId ?? id);
    if (!credential) return;
    try {
      const result = await gameApi.checkRoom(id, credential);
      if (room.value?.id === id && room.value.revision === revision) feedback.value = result;
    } catch { /* A later check or snapshot can refresh the highlights. */ }
  }

  function setMessage(text: string, tone: MessageTone = "info"): void {
    message.value = text;
    messageTone.value = tone;
  }

  const { roomConnection, connectedSeats, roomPending, roomMoves, start: startRoomLive, stop: stopRoomLive, setValue: setRoomValue } = useRoomSession({
    room, setRoom, setMessage, currentEpoch: () => gameEpoch,
  });

  function attachSaver({ id, revision }: GameDto): void {
    const epoch = ++gameEpoch;
    saver = new BoardSaveQueue(
      (board) => gameApi.save(id, board, revision),
      (saved, board) => {
        revision = saved.revision;
        if (epoch !== gameEpoch || game.value?.id !== id) return;
        const current = game.value;
        solo.value = saved.isComplete || boardsEqual(current.board, board) ? saved : { ...saved, board: current.board };
        if (saved.isComplete) clock.restore(Date.parse(saved.createdAt), Date.parse(saved.updatedAt));
        if (pendingLifeFeedback) {
          const { result, position } = pendingLifeFeedback;
          pendingLifeFeedback = null;
          applyLifeFeedback(result, position);
        }
      },
    );
    saveFailure.value = null;
    saving.value = false;
    activeSaveCalls = 0;
    pendingResetVersion = null;
    pendingLifeFeedback = null;
  }

  function reportSaveError(error: unknown): void {
    const code = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
    const stale = code === "stale_board" || code === "game_complete";
    saveFailure.value = stale ? "stale_board" : "save_failed";
    setMessage(stale
      ? "Сетка изменилась в другой вкладке или на другом устройстве. Загрузите сохранённую сетку, чтобы продолжить."
      : "Не удалось сохранить ход. Повторите сохранение или загрузите сохранённую сетку.", "error");
  }

  async function saveBoard(board: Board): Promise<boolean> {
    const queue = saver;
    if (!queue) return false;
    activeSaveCalls += 1;
    saving.value = true;
    try {
      await queue.enqueue(board);
      return true;
    } catch (error) {
      if (saver === queue) reportSaveError(error);
      return false;
    } finally {
      if (saver === queue) {
        activeSaveCalls -= 1;
        saving.value = activeSaveCalls > 0;
      }
    }
  }

  const conflicts = computed(() =>
    game.value && playMode.value === "lives" ? findConflicts(game.value.board) : [],
  );
  const markedCells = computed(() =>
    (playMode.value === "lives" || (feedbackMode.value === "check" && showHints.value))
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

  async function start(input: GameSettingsInput): Promise<string> {
    const settings = gameSettingsSchema.parse(input);
    const { feedbackMode: selectedFeedback, hints } = settings;
    stopRoomLive();
    status.value = "loading";
    setMessage("");
    solo.value = null;
    room.value = null;
    selected.value = null;
    saveFailure.value = null;
    checkingBoard.value = false;
    checkingMove.value = false;
    resetting.value = false;
    saver = null;
    const requestEpoch = ++gameEpoch;
    let created: GameDto;
    try {
      const { snapshot, playerCredential } = await gameApi.create(settings);
      created = snapshot;
      try { saveSoloCredential(snapshot.id, playerCredential); } catch { /* Guest play works without browser storage. */ }
    } catch (error) {
      if (requestEpoch === gameEpoch) status.value = "error";
      throw error;
    }
    if (requestEpoch !== gameEpoch) return created.id;
    solo.value = created;
    attachSaver(created);
    playMode.value = settings.playMode;
    feedbackMode.value = selectedFeedback;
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
    if (settings.playMode === "lives") void inspect(cloneBoard(created.board), boardVersion);
    return created.id;
  }

  async function startRoom(input: GameSettingsInput): Promise<string> {
    const settings = gameSettingsSchema.parse(input);
    const created = await gameApi.createDuo(settings);
    const roomId = created.snapshot.roomId ?? created.snapshot.id;
    saveRoomCredential(roomId, created.playerCredential);
    saveRoomInvite(roomId, created.inviteToken);
    return roomId;
  }

  async function createLobby(): Promise<string> {
    const created = await gameApi.createLobby();
    saveRoomCredential(created.lobby.id, created.playerCredential);
    saveRoomInvite(created.lobby.id, created.inviteToken);
    return created.lobby.id;
  }

  async function replay(): Promise<string> {
    const current = game.value;
    if (!current?.isComplete) throw new Error("Game is still in progress");
    const created = await gameApi.replay(current.id, room.value ? roomAccessToken(room.value.roomId ?? current.id) : undefined);
    if (!("playerCredential" in created)) return created.snapshot.roomId ?? current.id;
    const id = created.snapshot.id;
    try { saveSoloCredential(id, created.playerCredential); } catch { /* Guest play works without browser storage. */ }
    return id;
  }

  async function load(id: string, history = false): Promise<void> {
    stopRoomLive();
    status.value = "loading";
    setMessage("");
    solo.value = null;
    room.value = null;
    lobby.value = null;
    selected.value = null;
    saveFailure.value = null;
    checkingBoard.value = false;
    checkingMove.value = false;
    resetting.value = false;
    saving.value = false;
    activeSaveCalls = 0;
    const requestEpoch = ++gameEpoch;
    saver = null;
    let loaded: GameView;
    try {
      const inviteToken = history || typeof window === "undefined" ? null : new URLSearchParams(window.location.hash.slice(1)).get("invite");
      let credential = roomCredential(id);
      if (inviteToken) {
        if (!credential) {
          const prepared = await gameApi.prepareJoin(id, inviteToken);
          if (requestEpoch !== gameEpoch) return;
          credential = roomCredential(id) ?? prepared.playerCredential;
          saveRoomCredential(id, credential);
        }
        await gameApi.join(id, inviteToken, credential);
        if (requestEpoch !== gameEpoch) return;
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      }
      loaded = await gameApi.get(id, credential ?? readAccountToken(), history);
    } catch (error) {
      if (requestEpoch !== gameEpoch) return;
      status.value = "error";
      const permanent = permanentRoomFailure(error);
      const code = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
      if (code === "game_already_linked") {
        setMessage("Этот аккаунт уже участвует в комнате. Выйдите из аккаунта на этом устройстве и откройте приглашение как гость.", "error");
      } else setMessage(code === "invalid_invite"
        ? "Ссылка-приглашение недействительна. Попросите создателя отправить новую."
        : code === "room_full"
          ? "Комната уже заполнена: приглашение использовано другим игроком."
          : permanent === "unauthorized"
        ? "Нет доступа к комнате. Откройте действующую ссылку-приглашение от создателя."
        : permanent === "missing"
          ? "Игра больше не существует. Создайте новую на главной странице."
          : "Не удалось загрузить игру. Попробуйте ещё раз.", "error");
      throw error;
    }
    if (requestEpoch !== gameEpoch) return;
    if (loaded.mode === "lobby") {
      lobby.value = loaded;
      status.value = "ready";
      return;
    }
    if (loaded.mode === "duo") {
      setRoom(loaded);
      lifeEpoch += 1;
      selected.value = null;
      status.value = "ready";
      if (!history) startRoomLive(loaded.roomId ?? id);
      return;
    }
    solo.value = loaded;
    attachSaver(loaded);
    const play = readPlaySettings(id, loaded.createdAt);
    const settings = loaded.settings;
    playMode.value = settings?.playMode ?? play.mode;
    feedbackMode.value = settings?.feedbackMode ?? (play.mode === "lives" ? "always" : play.feedback);
    showHints.value = settings?.hints ?? play.hints;
    clock.restore(loaded.isComplete ? Date.parse(loaded.createdAt) : play.startedAt,
      loaded.isComplete ? Date.parse(loaded.updatedAt) : null);
    boardVersion += 1;
    lifeEpoch += 1;
    feedback.value = null;
    lives.value = readLives(id);
    selected.value = null;
    status.value = "ready";
    if (playMode.value === "lives" && game.value) void inspect(cloneBoard(game.value.board), boardVersion);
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
    if (room.value) {
      await setRoomValue(room.value, position, value);
      return;
    }
    const current = game.value;
    const previousFeedback = feedback.value;
    const next = cloneBoard(current.board);
    next[position.row][position.col] = value;
    solo.value = { ...current, board: next };
    boardVersion += 1;
    feedback.value = null;
    setMessage("");
    if (playMode.value === "lives") {
      const epoch = gameEpoch;
      checkingMove.value = true;
      try {
        const result = await gameApi.check(current.id, next);
        if (epoch !== gameEpoch) return;
        pendingLifeFeedback = { result, position };
        await saveBoard(next);
      } catch {
        if (epoch !== gameEpoch) return;
        solo.value = current;
        feedback.value = previousFeedback;
        setMessage("Не удалось проверить ход. Повторите ввод.", "error");
      } finally {
        if (epoch === gameEpoch) checkingMove.value = false;
      }
      return;
    }
    await saveBoard(next);
  }

  async function reset(): Promise<void> {
    if (!game.value || game.value.isComplete || room.value || saving.value || resetting.value || checking.value || saveError.value) {
      return;
    }
    resetting.value = true;
    const epoch = gameEpoch;
    const next = cloneBoard(game.value.puzzle);
    solo.value = { ...game.value, board: next, isComplete: false };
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
      checkingBoard.value = true;
      const id = room.value.id;
      const epoch = gameEpoch;
      const revision = room.value.revision;
      try {
        const credential = roomAccessToken(room.value.roomId ?? id);
        if (!credential) return;
        const result = await gameApi.checkRoom(id, credential);
        if (epoch === gameEpoch && room.value?.id === id && room.value.revision === revision) {
          feedback.value = playMode.value === "lives" || (feedbackMode.value === "check" && showHints.value) ? result : null;
          setMessage(checkResultMessage(result), checkResultTone(result));
        }
      } catch {
        if (epoch === gameEpoch && room.value?.id === id && room.value.revision === revision) {
          setMessage("Не удалось проверить игру. Попробуйте ещё раз.", "error");
        }
      } finally {
        if (epoch === gameEpoch && room.value?.id === id) checkingBoard.value = false;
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

    checkingBoard.value = true;
    const epoch = gameEpoch;
    const id = game.value.id;
    try {
      await saver?.flush();
    } catch (error) {
      if (epoch === gameEpoch) {
        reportSaveError(error);
        checkingBoard.value = false;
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
        checkingBoard.value = false;
      }
      return;
    }
    if (epoch !== gameEpoch) return;
    checkingBoard.value = false;
    if (!game.value || game.value.id !== id || version !== boardVersion) return;
    tickTime();
    if (timeExpired.value) return;
    feedback.value = playMode.value === "lives" || (feedbackMode.value === "check" && showHints.value) ? result : null;

    setMessage(checkResultMessage(result), checkResultTone(result));
  }

  function applyLifeFeedback(result: CheckGameResult, position?: Position): void {
    const current = solo.value;
    if (!current) return;
    if (position && current.board[position.row][position.col] !== EMPTY &&
        result.incorrectCells.some((cell) => cell.row === position.row && cell.col === position.col)) {
      lives.value = Math.max(0, lives.value - 1);
      saveLives(current.id, lives.value);
      if (lives.value === 0) setMessage("Жизни закончились. Сбросьте игру, чтобы начать заново.", "error");
    }
    feedback.value = result;
  }

  async function inspect(board: Board, version: number): Promise<void> {
    if (!game.value) return;
    const id = game.value.id;
    const epoch = lifeEpoch;
    try {
      const result = await gameApi.check(id, board);
      if (!game.value || game.value.id !== id || playMode.value !== "lives" || epoch !== lifeEpoch) return;
      if (version === boardVersion) applyLifeFeedback(result);
    } catch {
      if (epoch === lifeEpoch && version === boardVersion) setMessage("Не удалось проверить ход. Попробуйте ещё раз.", "error");
    }
  }

  function persistPlaySettings(): void {
    if (!game.value) return;
    const play: PlaySettings = { mode: playMode.value, feedback: feedbackMode.value, hints: showHints.value, startedAt: startedAt.value, finishedAt: finishedAt.value };
    savePlaySettings(game.value.id, play);
  }

  function tickTime(): void {
    clock.tick();
    if (timeExpired.value) setMessage(room.value ? "Время комнаты вышло." : "Время вышло. Сбросьте игру, чтобы попробовать снова.", "error");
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
    if (!queue || saving.value || saveFailure.value !== "save_failed") return;
    saving.value = true;
    try {
      await queue.retry();
      if (queue !== saver) return;
      finishPendingReset();
      saveFailure.value = null;
      if (lives.value > 0) setMessage("Ход сохранён.", "success");
    } catch (error) {
      if (queue === saver) reportSaveError(error);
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
    lobby,
    roomConnection,
    connectedSeats,
    roomPending,
    roomMoves,
    selected,
    cells,
    status,
    message,
    messageTone,
    saving,
    pendingSoloSave,
    saveError,
    saveConflict,
    checking,
    resetting,
    canEdit,
    feedbackMode,
    showHints,
    lives,
    playMode,
    elapsedSeconds,
    remainingSeconds,
    timeExpired,
    tickTime,
    start,
    startRoom,
    createLobby,
    replay,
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
