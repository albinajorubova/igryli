import axios from "axios";
import { ref, type Ref } from "vue";
import { applyCommittedCell, staleCellResponseSchema, type CellMoveAck, type CellMoveCommand, type CellValue, type PlayerSeat, type Position, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { gameApi } from "../api/game";
import type { MessageTone } from "./check-result-message";
import { roomAccessToken } from "./room-credential";
import { RoomLive, permanentRoomFailure, type RoomConnectionState } from "./room-live";

type RoomSessionOptions = {
  room: Ref<RoomSnapshot | null>;
  setRoom: (snapshot: RoomSnapshot) => void;
  setMessage: (text: string, tone?: MessageTone) => void;
  currentEpoch: () => number;
};

/** Coordinates room transport, revision recovery, and committed cell commands. */
export function useRoomSession({ room, setRoom, setMessage, currentEpoch }: RoomSessionOptions) {
  const roomConnection = ref<RoomConnectionState>("disconnected");
  const connectedSeats = ref<PlayerSeat[]>([]);
  const roomPending = ref(false);
  const roomMoves = ref<CellMoveAck[]>([]);
  let live: RoomLive | null = null;
  let resyncing = false;
  let targetRoomRevision = 0;

  function stop(): void {
    live?.stop();
    live = null;
    connectedSeats.value = [];
    roomConnection.value = "disconnected";
    roomPending.value = false;
    roomMoves.value = [];
    resyncing = false;
    targetRoomRevision = 0;
  }

  async function resync(targetRevision = room.value?.revision ?? 0): Promise<void> {
    targetRoomRevision = Math.max(targetRoomRevision, targetRevision);
    if (!room.value || resyncing) return;
    resyncing = true;
    roomConnection.value = "syncing";
    const id = room.value.id;
    const roomId = room.value.roomId ?? id;
    const epoch = currentEpoch();
    try {
      const loaded = await gameApi.get(roomId, roomAccessToken(roomId));
      if (epoch === currentEpoch() && loaded.mode === "duo" && room.value?.id === id) {
        if (loaded.id !== id) {
          targetRoomRevision = 0;
          live?.reconnect();
          setRoom(loaded);
          return;
        }
        if (loaded.revision >= room.value.revision) setRoom(loaded);
        if (room.value.revision < targetRoomRevision) live?.reconnect();
        else if (live && roomConnection.value === "syncing") roomConnection.value = "ready";
      }
    } catch (error) {
      if (epoch === currentEpoch()) {
        const permanent = permanentRoomFailure(error);
        if (permanent) {
          if (live) live.stopWithError(permanent);
          else roomConnection.value = permanent;
        } else {
          setMessage("Не удалось синхронизировать комнату. Повторяем подключение.", "error");
          live?.reconnect();
        }
      }
    } finally {
      resyncing = false;
    }
  }

  function onEvent(event: SocketEvent): void {
    if (!room.value) return;
    if (event.type === "room.heartbeat") return;
    if (event.type === "room.snapshot") {
      const changed = event.snapshot.id !== room.value.id;
      if (changed) targetRoomRevision = 0;
      if (changed || event.snapshot.revision >= room.value.revision) setRoom(event.snapshot);
      connectedSeats.value = event.connectedSeats;
      if (room.value.revision < targetRoomRevision) void resync(targetRoomRevision);
    } else if (event.type === "cell.changed") {
      const applied = applyCommittedCell(room.value, event);
      if (applied.kind === "gap") void resync(event.revision);
      else if (applied.kind === "applied") {
        setRoom(applied.room);
        roomMoves.value = [event, ...roomMoves.value].slice(0, 100);
      }
    } else if (event.type === "game.completed") {
      if (event.revision === room.value.revision) setRoom({ ...room.value, isComplete: true, updatedAt: event.completedAt });
      else if (event.revision > room.value.revision) void resync(event.revision);
    } else {
      connectedSeats.value = event.connected
        ? [...new Set([...connectedSeats.value, event.seat])].sort()
        : connectedSeats.value.filter((seat) => seat !== event.seat);
      if (event.connected && !room.value.players.some((player) => player.seat === event.seat)) void resync();
    }
  }

  function start(id: string): void {
    const credential = roomAccessToken(id);
    if (!credential) {
      roomConnection.value = "unauthorized";
      setMessage("Нет доступа к комнате. Откройте действующую ссылку-приглашение от создателя.", "error");
      return;
    }
    if (typeof WebSocket === "undefined") {
      setMessage("Браузер не поддерживает подключение к комнате.", "error");
      return;
    }
    live = new RoomLive(id, credential, (state) => {
      roomConnection.value = state === "ready" && (resyncing || (room.value?.revision ?? 0) < targetRoomRevision) ? "syncing" : state;
      if (state === "unauthorized") setMessage("Доступ к комнате недействителен. Откройте новую ссылку-приглашение от создателя.", "error");
      if (state === "missing") setMessage("Комната больше не существует. Создайте новую игру.", "error");
    }, onEvent);
    live.start();
  }

  async function setValue(currentRoom: RoomSnapshot, position: Position, value: CellValue): Promise<void> {
    const epoch = currentEpoch();
    const credential = roomAccessToken(currentRoom.roomId ?? currentRoom.id);
    if (!credential) return;
    const command: CellMoveCommand = {
      ...position, value, expectedValue: currentRoom.board[position.row][position.col], mutationId: crypto.randomUUID(),
    };
    roomPending.value = true;
    setMessage("Сохраняем ход…");
    try {
      let ack: CellMoveAck;
      try {
        ack = await gameApi.move(currentRoom.id, command, credential);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response) throw error;
        if (epoch !== currentEpoch() || room.value?.id !== currentRoom.id) return;
        ack = await gameApi.move(currentRoom.id, command, credential);
      }
      if (epoch !== currentEpoch() || room.value?.id !== currentRoom.id) return;
      const applied = applyCommittedCell(room.value, ack);
      if (applied.kind === "applied") {
        setRoom(applied.room);
        roomMoves.value = [ack, ...roomMoves.value].slice(0, 100);
      }
      else if (applied.kind === "gap") await resync(ack.revision);
      setMessage(ack.isComplete ? "Сетка решена." : room.value?.remainingLives === 0 ? "Жизни закончились." : "Ход сохранён.", ack.isComplete ? "success" : room.value?.remainingLives === 0 ? "error" : "info");
    } catch (error) {
      if (epoch !== currentEpoch() || room.value?.id !== currentRoom.id) return;
      const stale = axios.isAxiosError(error) ? staleCellResponseSchema.safeParse(error.response?.data) : null;
      if (stale?.success) {
        if (stale.data.snapshot.revision >= room.value.revision) setRoom(stale.data.snapshot);
        setMessage("Клетка уже изменена другим игроком. Показано сохранённое значение.", "error");
      } else {
        await resync();
        if (epoch === currentEpoch() && room.value?.id === currentRoom.id) setMessage("Не удалось подтвердить ход. Сверьте клетку с обновлённой сеткой.", "error");
      }
    } finally {
      if (epoch === currentEpoch()) roomPending.value = false;
    }
  }

  return { roomConnection, connectedSeats, roomPending, roomMoves, start, stop, setValue };
}
