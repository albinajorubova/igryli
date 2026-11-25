import { socketEventSchema, type SocketEvent } from "@sudoku/shared";
import { gameApi, roomSocketUrl } from "../api/game";

export type RoomConnectionState = "disconnected" | "connecting" | "syncing" | "ready";

/** Reconnects with a fresh one-use ticket and waits for a snapshot before enabling edits. */
export class RoomLive {
  private socket: WebSocket | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private generation = 0;

  constructor(
    private readonly id: string,
    private readonly credential: string,
    private readonly onState: (state: RoomConnectionState) => void,
    private readonly onEvent: (event: SocketEvent) => void,
  ) {}

  start(): void {
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.onState("disconnected");
  }

  reconnect(): void {
    this.socket?.close();
    if (!this.socket) this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return;
    this.onState("disconnected");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, 1000);
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    this.onState("connecting");
    try {
      const { ticket } = await gameApi.socketTicket(this.id, this.credential);
      if (this.stopped || generation !== this.generation) return;
      const socket = new WebSocket(roomSocketUrl(this.id), ["sudoku.v1", `ticket.${ticket}`]);
      this.socket = socket;
      let receivedSnapshot = false;
      socket.onopen = () => {
        if (!this.stopped && generation === this.generation) this.onState("syncing");
      };
      socket.onmessage = (message) => {
        if (this.stopped || generation !== this.generation) return;
        let payload: unknown;
        try { payload = JSON.parse(String(message.data)); } catch { socket.close(); return; }
        const parsed = socketEventSchema.safeParse(payload);
        if (!parsed.success) {
          socket.close();
          return;
        }
        if (!receivedSnapshot && parsed.data.type !== "room.snapshot") {
          socket.close();
          return;
        }
        this.onEvent(parsed.data);
        if (parsed.data.type === "room.snapshot") {
          receivedSnapshot = true;
          this.onState("ready");
        }
      };
      socket.onerror = () => socket.close();
      socket.onclose = () => {
        if (generation !== this.generation) return;
        this.socket = null;
        this.scheduleRetry();
      };
    } catch {
      if (generation === this.generation) this.scheduleRetry();
    }
  }
}
