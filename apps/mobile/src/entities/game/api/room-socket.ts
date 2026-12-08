import { socketEventSchema, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { createGameClient } from "./game-client";

export type RoomSocketState = "disconnected" | "connecting" | "syncing" | "ready";

/** Requires an authenticated snapshot before reporting a room as ready. */
export class RoomSocket {
  private socket: WebSocket | null = null;
  private generation = 0;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private resyncRevision: number | null = null;
  state: RoomSocketState = "disconnected";

  constructor(
    private readonly client: ReturnType<typeof createGameClient>,
    private readonly onState: (state: RoomSocketState) => void,
    private readonly onEvent: (event: SocketEvent) => void,
  ) {}

  async connect(id: string, credential: string): Promise<void> {
    this.disconnect();
    const generation = this.generation;
    this.setState("connecting");
    let ticket: string;
    try {
      ({ ticket } = await this.client.socketTicket(id, credential));
    } catch (error) {
      if (generation === this.generation) this.setState("disconnected");
      throw error;
    }
    if (generation !== this.generation) return;
    const socket = new WebSocket(this.client.socketUrl(id), ["sudoku.v1", `ticket.${ticket}`]);
    this.socket = socket;
    let hasSnapshot = false;
    const watch = (delay: number) => {
      if (this.watchdog) clearTimeout(this.watchdog);
      this.watchdog = setTimeout(() => {
        if (generation === this.generation) this.disconnect();
      }, delay);
    };
    watch(10_000);
    socket.onopen = () => {
      if (generation !== this.generation) {
        // Android may finish a handshake after close() was called.
        socket.close();
        return;
      }
      this.setState("syncing");
    };
    socket.onmessage = (message) => {
      if (generation !== this.generation) return;
      let payload: unknown;
      try { payload = JSON.parse(String(message.data)); } catch { this.disconnect(); return; }
      const event = socketEventSchema.safeParse(payload);
      if (!event.success || (!hasSnapshot && event.data.type !== "room.snapshot")) {
        this.disconnect();
        return;
      }
      this.onEvent(event.data);
      if (generation !== this.generation) return;
      watch(30_000);
      if (event.data.type === "room.snapshot") {
        hasSnapshot = true;
        this.setState("ready");
      }
    };
    socket.onerror = () => {
      if (generation === this.generation) this.disconnect();
    };
    socket.onclose = () => {
      if (generation === this.generation) {
        this.socket = null;
        this.disconnect();
      }
    };
  }

  async resync(id: string, credential: string, revision: number, onSnapshot: (snapshot: RoomSnapshot) => void): Promise<void> {
    if (this.resyncRevision !== null) {
      this.resyncRevision = Math.max(this.resyncRevision, revision);
      return;
    }
    if (this.state !== "ready") return;
    const generation = this.generation;
    this.resyncRevision = revision;
    this.setState("syncing");
    try {
      const snapshot = await this.client.get(id, credential);
      if (generation !== this.generation) return;
      if (snapshot.mode !== "duo" || snapshot.revision < this.resyncRevision) {
        this.disconnect();
        return;
      }
      onSnapshot(snapshot);
      if (generation !== this.generation) return;
      this.resyncRevision = null;
      this.setState("ready");
    } catch {
      if (generation === this.generation) this.disconnect();
    }
  }

  disconnect(): void {
    this.generation += 1;
    this.resyncRevision = null;
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.socket?.close();
    this.socket = null;
    this.setState("disconnected");
  }

  private setState(state: RoomSocketState): void {
    if (this.state === state) return;
    this.state = state;
    this.onState(state);
  }
}
