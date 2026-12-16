import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { router, useLocalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { BlurTargetView } from "expo-blur";
import { ActivityIndicator, AppState, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DIGITS, MAX_LIVES, applyCommittedCell, gameSettingsSchema, isGivenCell, timeLimitSeconds,
  type Board, type CellMoveAck, type CellValue, type CheckGameResult, type GameSnapshot, type GameView, type PlayerSeat, type RoomLobby as Lobby,
  type Position, type RoomSnapshot, type SoloSnapshot, type SocketEvent } from "@sudoku/shared";
import { useGameServices, type GameServices } from "../../src/entities/game/api";
import { RoomSocket, type RoomSocketState } from "../../src/entities/game/api/room-socket";
import { GameTimer } from "../../src/entities/game/ui/GameTimer";
import { SudokuBoard } from "../../src/entities/game/ui/SudokuBoard";
import { AccountAccess } from "../../src/features/account/ui/AccountAccess";
import { ProfileSavedToast } from "../../src/features/account/ui/ProfileSavedToast";
import { RoomChat } from "../../src/features/room-chat/ui/RoomChat";
import { RoomLobby } from "../../src/features/room-lobby/ui/RoomLobby";
import { editSoloBoard, resetSoloBoard, saveSoloBoard } from "../../src/features/play-solo/model/solo-board";
import { createInviteLink, inviteFromUrl } from "../../src/features/start-game/model/invite-link";
import { saveStartedSolo } from "../../src/features/start-game/model/start-solo";
import { ApiRequestError } from "../../src/shared/api/http";
import { mobileWebUrl } from "../../src/shared/config/runtime";
import type { SoloLocalState } from "../../src/shared/storage/game-storage";
import { readAccountToken } from "../../src/shared/storage/account-session";
import { SettingsButton } from "../../src/shared/ui/SettingsButton";
import { colors } from "../../src/shared/ui/theme";

type ScreenState = { status: "loading" } | { status: "ready"; game: GameSnapshot } | { status: "lobby"; lobby: Lobby } | { status: "error"; message: string };

function resultMessage(result: CheckGameResult): string {
  if (result.isCorrect) return "Готово. Сетка собрана верно.";
  if (result.hasConflicts) return "Есть повторы в строке, столбце или квадрате.";
  if (result.incorrectCells.length > 0) return "Есть неверные цифры.";
  if (!result.isComplete) return "Введённые цифры верны, но ещё есть пустые клетки.";
  return "Сетка заполнена, но решение неверное.";
}

function mutationId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === "x" ? random : (random & 3) | 8).toString(16);
  });
}

function loadError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === "invalid_invite") return "Ссылка-приглашение недействительна. Попросите новую ссылку.";
    if (error.code === "room_full") return "Комната уже заполнена.";
    if (error.code === "game_already_linked") return "Этот аккаунт уже участвует в комнате. Выйдите из аккаунта на этом устройстве и откройте приглашение как гость.";
    if (error.status === 401) return "Нет доступа к комнате. Откройте ссылку-приглашение.";
    if (error.status === 404) return "Игра больше не существует.";
  }
  return "Не удалось загрузить игру. Проверьте соединение и повторите попытку.";
}

export default function GameScreen() {
  const services = useGameServices();
  return <Game key={services.origin} {...services} />;
}

function Game({ gameClient, storage, origin }: GameServices) {
  const params = useLocalSearchParams<{ id: string; invite?: string; unsaved?: string; history?: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const history = params.history === "1";
  const incomingUrl = Linking.useURL();
  const invite = typeof params.invite === "string" && params.invite.length === 43
    ? params.invite : inviteFromUrl(incomingUrl, id);
  const [state, setState] = useState<ScreenState>({ status: "loading" });
  const [selected, setSelected] = useState<Position | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [message, setMessage] = useState("");
  const [marks, setMarks] = useState<CheckGameResult | null>(null);
  const [local, setLocal] = useState<SoloLocalState | null>(null);
  const [connection, setConnection] = useState<RoomSocketState>("disconnected");
  const [connectedSeats, setConnectedSeats] = useState<PlayerSeat[]>([]);
  const [latestMove, setLatestMove] = useState<Position | null>(null);
  const [roomMoves, setRoomMoves] = useState<CellMoveAck[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const chatBackground = useRef<ComponentRef<typeof View>>(null);
  const [roomInvite, setRoomInvite] = useState<string | null>(null);
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  const [profileSaves, setProfileSaves] = useState(0);
  const gameRef = useRef<GameSnapshot | null>(null);
  const credentialRef = useRef<string | null>(null);
  const socketRef = useRef<RoomSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  const requestVersion = useRef(0);
  const consumedInvite = useRef<string | null>(null);
  const appActive = useRef(true);

  const setGame = useCallback((game: GameSnapshot) => {
    const previous = gameRef.current;
    if (previous?.mode === "duo" && game.mode === "duo" && previous.id !== game.id) {
      setSelected(null);
      setLatestMove(null);
      setRoomMoves([]);
      setChatOpen(false);
      setMessage("");
    }
    if (game.mode === "duo" && (previous?.id !== game.id || previous.revision !== game.revision)) setMarks(null);
    gameRef.current = game;
    setState({ status: "ready", game });
  }, []);

  const resyncRoom = useCallback((targetRevision = 0) => {
    const credential = credentialRef.current;
    const current = gameRef.current;
    if (!credential || current?.mode !== "duo") return;
    return socketRef.current?.resync(id, credential, Math.max(current.revision, targetRevision), (loaded) => {
      const latest = gameRef.current;
      if (latest?.mode === "duo" && loaded.id !== latest.id) {
        socketRef.current?.disconnect();
        return;
      }
      if (latest?.mode === "duo" && loaded.revision >= latest.revision) setGame(loaded);
    });
  }, [id, setGame]);

  const connectRoom = useCallback((credential: string) => {
    socketRef.current?.disconnect();
    if (reconnectRef.current) clearTimeout(reconnectRef.current);
    reconnectRef.current = null;
    const version = requestVersion.current;
    const socket = new RoomSocket(gameClient, (status) => {
      if (version !== requestVersion.current || socketRef.current !== socket) return;
      setConnection(status);
      if (status === "ready" && reconnectRef.current) {
        clearTimeout(reconnectRef.current);
        reconnectRef.current = null;
      }
      if (status === "disconnected" && appActive.current) {
        reconnectRef.current = setTimeout(() => {
          if (version === requestVersion.current && appActive.current) connectRoom(credential);
        }, 2500);
      }
    }, (event: SocketEvent) => {
      if (version !== requestVersion.current) return;
      const current = gameRef.current;
      if (current?.mode !== "duo" || event.type === "room.heartbeat") return;
      if (event.type === "room.snapshot") {
        if (event.snapshot.id !== current.id || event.snapshot.revision >= current.revision) setGame(event.snapshot);
        setConnectedSeats(event.connectedSeats);
      } else if (event.type === "cell.changed") {
        const applied = applyCommittedCell(current, event);
        if (applied.kind === "gap") void resyncRoom(event.revision);
        if (applied.kind === "applied") {
          setGame(applied.room);
          setRoomMoves((moves) => [event, ...moves].slice(0, 100));
          if (event.actorSeat !== current.selfSeat) {
            setLatestMove({ row: event.row, col: event.col });
          }
        }
      } else if (event.type === "game.completed") {
        if (event.revision === current.revision) setGame({ ...current, isComplete: true, updatedAt: event.completedAt });
        else if (event.revision > current.revision) void resyncRoom(event.revision);
      } else {
        setConnectedSeats((seats) => event.connected
          ? [...new Set([...seats, event.seat])].sort()
          : seats.filter((seat) => seat !== event.seat));
        if (event.connected && !current.players.some((player) => player.seat === event.seat)) void resyncRoom();
      }
    });
    socketRef.current = socket;
    void socket.connect(id, credential).catch((error: unknown) => {
      if (version !== requestVersion.current || socketRef.current !== socket) return;
      if (error instanceof ApiRequestError && (error.status === 401 || error.status === 404)) {
        if (reconnectRef.current) clearTimeout(reconnectRef.current);
        setMessage(loadError(error));
      } else setMessage("Нет соединения с комнатой. Повторяем подключение.");
    });
  }, [id, gameClient, resyncRoom, setGame]);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    socketRef.current?.disconnect();
    if (reconnectRef.current) clearTimeout(reconnectRef.current);
    busyRef.current = false;
    setBusy(false);
    setSelected(null);
    setMarks(null);
    setLatestMove(null);
    setRoomMoves([]);
    setChatOpen(false);
    setNeedsReload(false);
    setMessage("");
    setState({ status: "loading" });
    gameRef.current = null;
    if (!id) {
      setState({ status: "error", message: "Не указан ID игры." });
      return;
    }
    try {
      const [stored, accountToken] = await Promise.all([storage.readRoomCredential(id), readAccountToken(origin).catch(() => undefined)]);
      const credentialReadFailed = stored.status === "error";
      let credential = stored.status === "ready" ? stored.value : null;
      if (!history && invite && consumedInvite.current !== invite) {
        if (credentialReadFailed) throw new Error("credential storage");
        if (!credential) {
          const prepared = await gameClient.prepareJoin(id, invite);
          if (version !== requestVersion.current) return;
          credential = prepared.playerCredential;
          await storage.saveRoomCredential(id, credential);
        }
        if (version !== requestVersion.current) return;
        await gameClient.join(id, invite, credential, accountToken);
        if (version !== requestVersion.current) return;
        consumedInvite.current = invite;
        router.replace({ pathname: "/game/[id]", params: { id } });
      }
      let game: GameView;
      try { game = await gameClient.get(id, credential ?? accountToken, history); }
      catch (error) {
        if (credentialReadFailed && error instanceof ApiRequestError && error.status === 401)
          throw new Error("credential storage");
        throw error;
      }
      if (version !== requestVersion.current) return;
      credentialRef.current = credential ?? accountToken ?? null;
      if (!history) void storage.saveLastGameId(id);
      if (game.mode === "lobby") {
        const savedInvite = game.selfSeat === 1 ? await storage.readRoomInvite(id) : null;
        if (version !== requestVersion.current) return;
        setRoomInvite(savedInvite?.status === "ready" ? savedInvite.value : null);
        setState({ status: "lobby", lobby: game });
        return;
      }
      if (game.mode === "solo") {
        const storedSolo = await storage.readSoloLocalState(id);
        if (version !== requestVersion.current) return;
        if (storedSolo.status === "error") setMessage("Локальные настройки не прочитаны. Используются настройки партии с сервера.");
        const fallback = gameSettingsSchema.parse({ difficulty: game.difficulty });
        const settings = game.settings ?? (storedSolo.status === "ready" ? storedSolo.value?.settings : null) ?? fallback;
        const nextLocal = { settings, startedAt: storedSolo.status === "ready" && storedSolo.value
          ? storedSolo.value.startedAt : Date.parse(game.createdAt), remainingLives: storedSolo.status === "ready" && storedSolo.value
            ? storedSolo.value.remainingLives : MAX_LIVES };
        setLocal(nextLocal);
        setGame(game);
        if (settings.playMode === "lives") void gameClient.checkSolo(id, game.board).then((result) => {
          if (version === requestVersion.current && gameRef.current === game) setMarks(result);
        }).catch(() => undefined);
      } else {
        setLocal(null);
        setGame(game);
        if (!history && credentialRef.current) connectRoom(credentialRef.current);
        if (game.selfSeat === 1 && game.players.length === 1) {
          const savedInvite = await storage.readRoomInvite(id);
          if (version === requestVersion.current && savedInvite.status === "ready") setRoomInvite(savedInvite.value);
        } else setRoomInvite(null);
      }
    } catch (error) {
      if (version === requestVersion.current) setState({ status: "error", message:
        error instanceof Error && error.message === "credential storage"
          ? "Не удалось прочитать доступ к комнате. Повторите попытку." : loadError(error) });
    }
  }, [id, history, invite, origin, gameClient, storage, connectRoom, setGame]);

  useEffect(() => {
    void load();
    const subscription = AppState.addEventListener("change", (status) => {
      appActive.current = status === "active";
      if (!appActive.current) socketRef.current?.disconnect();
      else if (!history && gameRef.current?.mode === "duo" && credentialRef.current) connectRoom(credentialRef.current);
    });
    return () => {
      requestVersion.current += 1;
      socketRef.current?.disconnect();
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      subscription.remove();
    };
  }, [load, connectRoom, history]);

  const game = state.status === "ready" ? state.game : null;
  const solo = game?.mode === "solo" ? game : null;
  const room = game?.mode === "duo" ? game : null;
  const settings = room?.settings ?? local?.settings;
  const startedAt = game ? (room || game.isComplete ? Date.parse(game.createdAt) : local?.startedAt ?? Date.parse(game.createdAt)) : 0;
  const deadline = game ? startedAt + timeLimitSeconds(game.difficulty) * 1000 : 0;
  const timeExpired = settings?.playMode === "timed" && !!game && !game.isComplete &&
    (expiredAt === deadline || Date.now() >= deadline);
  const lives = room?.remainingLives ?? local?.remainingLives ?? MAX_LIVES;
  const canEditWhenIdle = !!game && !history && !game.isComplete && !needsReload && !timeExpired &&
    !(settings?.playMode === "lives" && lives === 0) && (!room || connection === "ready");
  const canEdit = canEditWhenIdle && !busy;
  const canEnterWhenIdle = canEditWhenIdle && !!selected && !isGivenCell(game!.puzzle, selected.row, selected.col);
  const canEnter = canEnterWhenIdle && !busy;

  useEffect(() => {
    if (!game || game.isComplete || settings?.playMode !== "timed") return;
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      setExpiredAt(deadline);
      return;
    }
    const timer = setTimeout(() => setExpiredAt(deadline), remainingMs);
    return () => clearTimeout(timer);
  }, [deadline, game?.isComplete, settings?.playMode]);

  useEffect(() => {
    if (!room || room.settings.playMode !== "lives" || !credentialRef.current) return;
    const revision = room.revision;
    let active = true;
    void gameClient.checkRoom(room.id, credentialRef.current).then((result) => {
      if (active && gameRef.current?.id === room.id && gameRef.current.revision === revision) setMarks(result);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [gameClient, room?.id, room?.revision, room?.settings.playMode]);

  useEffect(() => {
    if (!latestMove) return;
    const timer = setTimeout(() => setLatestMove(null), 3000);
    return () => clearTimeout(timer);
  }, [latestMove]);

  async function saveBoard(current: SoloSnapshot, board: Board, position?: Position): Promise<void> {
    if (busyRef.current || current.isComplete || needsReload) return;
    busyRef.current = true;
    const version = requestVersion.current;
    const isCurrent = () => version === requestVersion.current;
    setBusy(true);
    setMessage("");
    setGame({ ...current, board, isComplete: false });
    try {
      const result = await saveSoloBoard(gameClient, current, board, !!position && local?.settings.playMode === "lives", isCurrent);
      if (!isCurrent() || result.kind === "cancelled") return;
      if (result.kind === "check_failed") {
        setGame(current);
        setMessage("Не удалось проверить ход. Повторите ввод.");
        return;
      }
      if (result.kind === "save_failed") {
        const { error } = result;
        const stale = error instanceof ApiRequestError && (error.code === "stale_board" || error.code === "game_complete");
        if (!stale) setGame(current);
        setNeedsReload(true);
        setMessage(stale
          ? "Сетка изменилась в другой вкладке или на другом устройстве. Загрузите сохранённую сетку, чтобы продолжить."
          : "Не удалось подтвердить сохранение. Загрузите игру заново перед следующим ходом.");
        return;
      }
      const { snapshot, feedback } = result;
      setGame(snapshot);
      setMarks(feedback);
      if (!position) {
        const nextLocal = { settings: local?.settings ?? gameSettingsSchema.parse({ difficulty: current.difficulty }),
          startedAt: Date.now(), remainingLives: MAX_LIVES };
        setLocal(nextLocal);
        await storage.saveSoloLocalState(id, nextLocal);
        if (isCurrent()) setMessage("Сетка сброшена.");
      } else if (local && board[position.row][position.col] !== 0 &&
        feedback?.incorrectCells.some((cell) => cell.row === position.row && cell.col === position.col)) {
        const nextLocal = { ...local, remainingLives: Math.max(0, local.remainingLives - 1) };
        setLocal(nextLocal);
        // shortcut: solo lives are local, move them to the server for atomic board and lives updates.
        await storage.saveSoloLocalState(id, nextLocal);
        if (isCurrent() && nextLocal.remainingLives === 0) setMessage("Жизни закончились. Сбросьте игру, чтобы начать заново.");
      }
    } catch {
      if (isCurrent()) {
        setMessage("Не удалось сохранить локальные настройки.");
      }
    } finally {
      if (isCurrent()) { busyRef.current = false; setBusy(false); }
    }
  }

  async function moveRoom(current: RoomSnapshot, position: Position, value: CellValue): Promise<void> {
    const credential = credentialRef.current;
    if (!credential || busyRef.current || connection !== "ready") return;
    const command = { row: position.row, col: position.col, value,
      expectedValue: current.board[position.row][position.col], mutationId: mutationId() };
    const version = requestVersion.current;
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      let ack;
      try { ack = await gameClient.move(current.id, command, credential); }
      catch (error) {
        if (error instanceof ApiRequestError) throw error;
        ack = await gameClient.move(current.id, command, credential);
      }
      if (version !== requestVersion.current || gameRef.current?.id !== current.id) return;
      const latest = gameRef.current;
      if (latest?.mode === "duo") {
        const applied = applyCommittedCell(latest, ack);
        if (applied.kind === "applied") {
          setGame(applied.room);
          setRoomMoves((moves) => [ack, ...moves].slice(0, 100));
        }
        else if (applied.kind === "gap") await resyncRoom(ack.revision);
      }
      if (version !== requestVersion.current || gameRef.current?.id !== current.id) return;
      if (ack.isComplete) setMessage("Сетка решена.");
    } catch (error) {
      if (version !== requestVersion.current || gameRef.current?.id !== current.id) return;
      if (error instanceof ApiRequestError && error.code === "stale_cell" && error.snapshot) {
        const latest = gameRef.current;
        if (latest?.mode === "duo" && error.snapshot.revision >= latest.revision) setGame(error.snapshot);
        setMessage("Клетка уже изменена другим игроком. Показано сохранённое значение.");
      } else {
        await resyncRoom();
        if (version === requestVersion.current) setMessage("Не удалось подтвердить ход. Сверьте клетку с обновлённой сеткой.");
      }
    } finally {
      if (version === requestVersion.current) { busyRef.current = false; setBusy(false); }
    }
  }

  function setValue(value: CellValue): void {
    if (!canEnter || !selected || busyRef.current) return;
    if (solo) {
      const board = editSoloBoard(solo.board, solo.puzzle, selected, value);
      if (board) void saveBoard(solo, board, selected);
    } else if (room && room.board[selected.row][selected.col] !== value) {
      void moveRoom(room, selected, value);
    }
  }

  async function check(): Promise<void> {
    if (!game || !canEdit || busyRef.current) return;
    busyRef.current = true;
    const version = requestVersion.current;
    setBusy(true);
    setMessage("");
    try {
      const result = room && credentialRef.current ? await gameClient.checkRoom(room.id, credentialRef.current) :
        solo ? await gameClient.checkSolo(id, solo.board) : null;
      if (version !== requestVersion.current || !result) return;
      if (room && (gameRef.current?.id !== room.id || gameRef.current.revision !== room.revision)) return;
      setMarks(settings?.playMode === "lives" || settings?.feedbackMode === "check" && settings.hints ? result : null);
      setMessage(resultMessage(result));
    } catch {
      if (version === requestVersion.current) setMessage("Не удалось проверить игру. Попробуйте ещё раз.");
    } finally {
      if (version === requestVersion.current) { busyRef.current = false; setBusy(false); }
    }
  }

  async function replayGame(): Promise<void> {
    if (!game?.isComplete || busyRef.current) return;
    const version = requestVersion.current;
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      const token = await readAccountToken(origin);
      if (version !== requestVersion.current) return;
      const created = await gameClient.replay(game.id, room ? credentialRef.current ?? undefined : undefined, token);
      if (!("playerCredential" in created)) {
        if (version === requestVersion.current) await load();
        return;
      }
      const result = await saveStartedSolo(created, storage);
      if (version === requestVersion.current) router.push({ pathname: "/game/[id]",
        params: { id: result.id, ...(result.savedForResume ? {} : { unsaved: "1" }) } });
    } catch (error) {
      if (version === requestVersion.current) setMessage(error instanceof ApiRequestError && error.code === "account_session_required"
        ? "Сессия истекла. Откройте аккаунт и войдите снова."
        : "Не удалось создать повтор. Попробуйте ещё раз.");
    } finally {
      if (version === requestVersion.current) { busyRef.current = false; setBusy(false); }
    }
  }

  async function shareInvite(): Promise<void> {
    if (!room || !roomInvite) return;
    const link = createInviteLink(id, roomInvite, mobileWebUrl);
    try { await Share.share({ message: link }); }
    catch { setMessage("Не удалось открыть меню отправки ссылки."); }
  }

  const connectionLabel = connection === "ready" ? room?.players.length === 1 ? "Ожидаем друга" :
    connectedSeats.includes(room?.selfSeat === 1 ? 2 : 1) ? "Друг подключён" : "Друг не в сети" :
    connection === "disconnected" ? "Нет соединения" : "Синхронизация…";
  const closeChat = useCallback(() => setChatOpen(false), []);

  return (
    <View style={styles.safe}>
      <BlurTargetView ref={chatBackground} style={styles.gameSurface} pointerEvents={chatOpen ? "none" : "auto"}
        importantForAccessibility={chatOpen ? "no-hide-descendants" : "auto"}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          {router.canGoBack() && <Pressable accessibilityRole="button" accessibilityLabel="Назад"
            onPress={() => router.back()} style={styles.back}>
            <Text style={styles.backIcon}>←</Text>
          </Pressable>}
          <Text accessibilityRole="header" style={styles.headerTitle}>{state.status === "lobby" ? "Комната" : "Игра"}</Text>
          <SettingsButton disabled={busy} onPress={() => router.push("/settings")} />
        </View>
      <ScrollView contentContainerStyle={styles.content}>
        {state.status === "loading" && <ActivityIndicator accessibilityLabel="Загружаем игру" color={colors.accent} />}
        {state.status === "error" && <View style={styles.messageBox}>
          <Text accessibilityRole="alert" style={styles.error}>{state.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.primary}><Text style={styles.primaryText}>Повторить загрузку</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.replace("/")} style={styles.secondary}><Text style={styles.secondaryText}>На главную</Text></Pressable>
        </View>}
        {state.status === "lobby" && credentialRef.current && <RoomLobby key={state.lobby.id} initial={state.lobby}
          client={gameClient} credential={credentialRef.current} invite={roomInvite} onStarted={() => void load()} />}
        {game && (
          <>
            <View style={styles.top}>
              <Text style={styles.kicker}>{room ? "ОБЩАЯ КОМНАТА" : "ОДИН ИГРОК"} · {game.difficulty === "easy" ? "ЛЕГКО" : game.difficulty === "medium" ? "СРЕДНЕ" : "СЛОЖНО"}</Text>
              <Text style={styles.heading}>{room ? "Решаем вместе" : "Ваша сетка"}</Text>
              <Text accessibilityLiveRegion="polite" style={[styles.status, game.isComplete && styles.success]}>
                {game.isComplete ? "Сетка решена" : room ? connectionLabel + " · Игроков: " + room.players.length + " из 2" :
                  "Выберите клетку и введите цифру"}
              </Text>
            </View>
            <AccountAccess key={game.id} origin={origin} onSaved={() => setProfileSaves((count) => count + 1)} />
            {params.unsaved === "1" && <Text selectable style={styles.warning}>ID не сохранился на устройстве. Запишите его для восстановления: {id}</Text>}
            {room && connection === "disconnected" && credentialRef.current &&
              <Pressable accessibilityRole="button" onPress={() => connectRoom(credentialRef.current!)} style={styles.secondary}>
                <Text style={styles.secondaryText}>Повторить подключение</Text>
              </Pressable>}
            {settings && <View style={styles.metrics}>
              <GameTimer difficulty={game.difficulty} playMode={settings.playMode} startedAt={startedAt}
                finishedAt={game.isComplete ? Date.parse(game.updatedAt) : null} />
              {settings.playMode === "lives" && <Text style={[styles.metric, lives === 0 && styles.error]}>Жизни {lives} из {MAX_LIVES}</Text>}
            </View>}
            {room && !game.isComplete && roomInvite && room.players.length === 1 && <View style={styles.invite}>
              <Text style={styles.note}>Отправьте приглашение другу, чтобы он занял второе место.</Text>
              <Pressable accessibilityRole="button" onPress={() => void shareInvite()} style={styles.secondary}>
                <Text style={styles.secondaryText}>Пригласить друга ↗</Text>
              </Pressable>
              {!mobileWebUrl && <Text style={styles.note}>Для открытия ссылки в браузере настройте публичный веб-адрес. Сейчас ссылка откроется только в установленном приложении.</Text>}
            </View>}
            <SudokuBoard board={game.board} puzzle={game.puzzle} selected={selected} onSelect={setSelected}
              disabled={game.isComplete || needsReload} showConflicts={settings?.playMode === "lives"} marks={marks} latestMove={latestMove} />
            {!!message && <Text accessibilityRole="alert" style={[styles.note, (needsReload || message.includes("Не удалось") || message.includes("закончились")) && styles.error]}>{message}</Text>}
            {needsReload && <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.primary}>
              <Text style={styles.primaryText}>Загрузить сохранённую сетку</Text>
            </Pressable>}
            {!game.isComplete && <View style={styles.pad}>
              {DIGITS.map((digit) => <Pressable key={digit} accessibilityRole="button" accessibilityLabel={"Ввести " + digit}
                disabled={!canEnter} onPress={() => setValue(digit)}
                style={[styles.key, !canEnterWhenIdle && styles.disabled]}><Text style={styles.keyText}>{digit}</Text></Pressable>)}
              <Pressable accessibilityRole="button" disabled={!canEnter} onPress={() => setValue(0)}
                style={[styles.key, !canEnterWhenIdle && styles.disabled]}><Text style={styles.clearText}>Стереть</Text></Pressable>
            </View>}
            <View style={styles.actions}>
              {solo && !game.isComplete && <Pressable accessibilityRole="button" disabled={busy || needsReload}
                onPress={() => void saveBoard(solo, resetSoloBoard(solo.puzzle))}
                style={[styles.secondary, needsReload && styles.disabled]}><Text style={styles.secondaryText}>Сбросить</Text></Pressable>}
              {!game.isComplete && <Pressable accessibilityRole="button" disabled={!canEdit} onPress={() => void check()}
                style={[styles.primary, !canEditWhenIdle && styles.disabled]}><Text style={styles.primaryText}>Проверить</Text></Pressable>}
              {room && <Pressable accessibilityRole="button" onPress={() => setChatOpen(true)} style={styles.secondary}>
                <Text style={styles.secondaryText}>Чат</Text>
              </Pressable>}
              {game.isComplete && !history && <Pressable accessibilityRole="button" disabled={busy} onPress={() => void replayGame()}
                style={[styles.primary, busy && styles.disabled]}><Text style={styles.primaryText}>{busy ? "Создаём партию…" : "Повторить"}</Text></Pressable>}
            </View>
          </>
        )}
      </ScrollView>
      <ProfileSavedToast saves={profileSaves} />
      </SafeAreaView>
      </BlurTargetView>
      {room && chatOpen && <RoomChat blurTarget={chatBackground} moves={roomMoves} selfSeat={room.selfSeat} onClose={closeChat} />}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  gameSurface: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", minHeight: 56, paddingHorizontal: 16, gap: 12 },
  back: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  backIcon: { color: colors.ink, fontSize: 24 },
  headerTitle: { flex: 1, color: colors.ink, fontSize: 20, fontWeight: "600" },
  content: { width: "100%", maxWidth: 600, alignSelf: "center", gap: 14, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 48 },
  messageBox: { gap: 14, paddingTop: 40 },
  top: { gap: 4 },
  kicker: { color: colors.muted, fontSize: 12, fontWeight: "700", letterSpacing: 1.4 },
  heading: { color: colors.ink, fontSize: 28, fontWeight: "700" },
  status: { color: colors.accent, fontSize: 15, minHeight: 22 },
  success: { color: colors.success },
  metrics: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  metric: { color: colors.muted, fontSize: 15, fontWeight: "600" },
  note: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  warning: { color: "#775500", fontSize: 14 },
  error: { color: colors.danger, fontSize: 15 },
  invite: { gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  pad: { flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center" },
  key: { width: "18%", minHeight: 50, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  keyText: { color: colors.ink, fontSize: 23, fontWeight: "600" },
  clearText: { color: colors.ink, fontSize: 12, fontWeight: "600" },
  actions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  primary: { minHeight: 50, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, paddingVertical: 8 },
  primaryText: { color: colors.surface, fontSize: 16, fontWeight: "700" },
  secondary: { minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: colors.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingVertical: 8 },
  secondaryText: { color: colors.accent, fontSize: 15, fontWeight: "600", textAlign: "center" },
  disabled: { opacity: 0.45 },
});
