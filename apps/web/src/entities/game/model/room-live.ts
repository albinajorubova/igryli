import axios from "axios";
import { socketEventSchema, type SocketEvent } from "@sudoku/shared";
import { gameApi, roomSocketUrl } from "../api/game";

export type RoomConnectionState = "disconnected" | "connecting" | "syncing" | "ready" | "unauthorized" | "missing";

export function permanentRoomFailure(error: unknown): "unauthorized" | "missing" | null {
  if (!axios.isAxiosError(error)) return null;
  if (error.response?.status === 401 || error.response?.status === 403) return "unauthorized";
  if (error.response?.status === 404) return "missing";
  return null;
}

type RoomLiveTimings = { retryMs: number; snapshotMs: number; watchdogMs: number };
const defaultTimings: RoomLiveTimings = { retryMs: 1000, snapshotMs: 10000, watchdogMs: 30000 };

/** Reconnects with a fresh one-use ticket and waits for a snapshot before enabling edits. */
export class RoomLive {
  private socket: WebSocket | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private socketTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private generation = 0;

  constructor(
    private readonly id: string,
    private readonly credential: string,
    private readonly onState: (state: RoomConnectionState) => void,
    private readonly onEvent: (event: SocketEvent) => void,
    private readonly timings: RoomLiveTimings = defaultTimings,
  ) {}

  start(): void {
    void this.connect();
  }

  stop(): void {
    this.dispose();
    this.onState("disconnected");
  }

  stopWithError(state: "unauthorized" | "missing"): void {
    this.dispose();
    this.onState(state);
  }

  reconnect(): void {
    if (this.stopped) return;
    this.generation += 1;
    this.clearSocketTimer();
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.scheduleRetry();
  }

  private dispose(): void {
    this.stopped = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.clearSocketTimer();
    this.socket?.close();
    this.socket = null;
  }

  private clearSocketTimer(): void {
    if (this.socketTimer) clearTimeout(this.socketTimer);
    this.socketTimer = null;
  }

  private watchSocket(delay: number): void {
    this.clearSocketTimer();
    this.socketTimer = setTimeout(() => this.reconnect(), delay);
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return;
    this.onState("disconnected");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, this.timings.retryMs);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const generation = ++this.generation;
    this.onState("connecting");
    try {
      const { ticket } = await gameApi.socketTicket(this.id, this.credential);
      if (this.stopped || generation !== this.generation) return;
      const socket = new WebSocket(roomSocketUrl(this.id), ["sudoku.v1", `ticket.${ticket}`]);
      this.socket = socket;
      let receivedSnapshot = false;
      this.watchSocket(this.timings.snapshotMs);
      socket.onopen = () => {
        if (!this.stopped && generation === this.generation) this.onState("syncing");
      };
      socket.onmessage = (message) => {
        if (this.stopped || generation !== this.generation) return;
        let payload: unknown;
        try { payload = JSON.parse(String(message.data)); } catch { this.reconnect(); return; }
        const parsed = socketEventSchema.safeParse(payload);
        if (!parsed.success || (!receivedSnapshot && parsed.data.type !== "room.snapshot")) {
          this.reconnect();
          return;
        }
        this.onEvent(parsed.data);
        if (generation !== this.generation) return;
        if (parsed.data.type === "room.snapshot") {
          receivedSnapshot = true;
          this.onState("ready");
        }
        if (generation === this.generation) this.watchSocket(this.timings.watchdogMs);
      };
      socket.onerror = () => {
        if (generation === this.generation) this.reconnect();
      };
      socket.onclose = () => {
        if (generation !== this.generation) return;
        this.socket = null;
        this.clearSocketTimer();
        this.scheduleRetry();
      };
    } catch (error) {
      if (this.stopped || generation !== this.generation) return;
      const permanent = permanentRoomFailure(error);
      if (permanent) this.stopWithError(permanent);
      else this.scheduleRetry();
    }
  }
}
