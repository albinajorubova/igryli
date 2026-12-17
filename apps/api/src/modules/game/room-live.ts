import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import type { FastifyInstance } from "fastify";
import type { CellMoveAck, PlayerSeat, RoomSnapshot, SocketEvent } from "@sudoku/shared";
import { consumeSocketTicket } from "./socket-ticket";
import { HttpStatus } from "../../lib/http-status";

type RoomEvent = { event: SocketEvent; gameId?: string };
type Peer = { socket: Socket; seat: PlayerSeat; gameId?: string; queued: RoomEvent[]; input: Buffer };
const rooms = new Map<string, Set<Peer>>();
const maxFrameBytes = 1024;
const maxQueuedEvents = 128;
const maxPendingWriteBytes = 64 * 1024;

function frame(opcode: number, payload: Buffer): Buffer {
  const header = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length])
    : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 255]);
  return Buffer.concat([header, payload]);
}

function writeFrame(socket: Socket, opcode: number, payload: Buffer): boolean {
  if (socket.destroyed) return false;
  const message = frame(opcode, payload);
  if (socket.writableLength + message.length > maxPendingWriteBytes) {
    socket.destroy();
    return false;
  }
  socket.write(message);
  return true;
}

function send(peer: Peer, message: RoomEvent): void {
  if (peer.socket.destroyed) return;
  if (!peer.gameId) {
    if (peer.queued.length >= maxQueuedEvents) {
      peer.socket.destroy();
      return;
    }
    peer.queued.push(message);
  } else if (!message.gameId || message.gameId === peer.gameId) {
    writeFrame(peer.socket, 1, Buffer.from(JSON.stringify(message.event)));
  }
}

function publish(roomId: string, event: SocketEvent, gameId?: string): void {
  for (const peer of rooms.get(roomId) ?? []) send(peer, { event, gameId });
}

function connectedSeats(room: Set<Peer>): PlayerSeat[] {
  return [...new Set([...room].map((peer) => peer.seat))].sort();
}

function allowedOrigin(requestOrigin: string | undefined, webOrigin: string, host: string | undefined): boolean {
  if (requestOrigin === undefined || requestOrigin === webOrigin) return true;
  if (!host) return false;
  try {
    const parsed = new URL(requestOrigin);
    // React Native Android uses the WebSocket endpoint's HTTP(S) origin by default.
    return (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.host === host && parsed.origin === requestOrigin;
  } catch {
    return false;
  }
}

export function publishRoomMove(roomId: string, ack: CellMoveAck, gameId = roomId): void {
  publish(roomId, { type: "cell.changed", ...ack }, gameId);
  if (ack.isComplete && ack.completedAt) {
    publish(roomId, { type: "game.completed", revision: ack.revision, actorSeat: ack.actorSeat, completedAt: ack.completedAt }, gameId);
  }
}

export function refreshRoomConnections(roomId: string): void {
  for (const peer of rooms.get(roomId) ?? []) peer.socket.destroy();
}

function reject(socket: Socket, status: number, reason: string): void {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
}

function readFrames(peer: Peer, chunk: Buffer): void {
  peer.input = Buffer.concat([peer.input, chunk]);
  while (peer.input.length >= 2) {
    const first = peer.input[0];
    const second = peer.input[1];
    const lengthCode = second & 0x7f;
    if (lengthCode === 126 && peer.input.length < 4) return;
    if ((first & 0x70) !== 0 || (first & 0x80) === 0 || (second & 0x80) === 0 || lengthCode === 127) {
      peer.socket.destroy();
      return;
    }
    const length = lengthCode === 126 ? peer.input.readUInt16BE(2) : lengthCode;
    const offset = lengthCode === 126 ? 4 : 2;
    if (length > maxFrameBytes || peer.input.length > maxFrameBytes + 16) {
      peer.socket.destroy();
      return;
    }
    if (peer.input.length < offset + 4 + length) return;
    const payload = Buffer.from(peer.input.subarray(offset + 4, offset + 4 + length));
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= peer.input[offset + (i % 4)];
    peer.input = peer.input.subarray(offset + 4 + length);
    const opcode = first & 0x0f;
    if (opcode === 8) {
      if (writeFrame(peer.socket, 8, Buffer.alloc(0))) peer.socket.end();
      return;
    }
    if (opcode === 9) {
      if (!writeFrame(peer.socket, 10, payload)) return;
    } else if (opcode !== 10) {
      peer.socket.destroy();
      return;
    }
  }
}

/** Installs the single-instance room stream on Fastify's HTTP server. */
export function attachRoomLive(app: FastifyInstance, origin: string, getSnapshot: (id: string, seat: PlayerSeat) => Promise<RoomSnapshot>, heartbeatMs = 10_000): void {
  const peers = new Set<Peer>();
  const heartbeat = setInterval(() => {
    for (const peer of peers) if (peer.gameId) send(peer, { event: { type: "room.heartbeat" } });
  }, heartbeatMs);
  heartbeat.unref();
  const upgrade = (request: IncomingMessage, socket: Socket, head: Buffer): void => {
    const match = /^\/api\/games\/([^/?]+)\/live$/.exec(request.url ?? "");
    if (!match) return reject(socket, HttpStatus.NOT_FOUND, "Not Found");
    let id: string;
    try { id = decodeURIComponent(match[1]); } catch { return reject(socket, HttpStatus.NOT_FOUND, "Not Found"); }
    const protocols = (request.headers["sec-websocket-protocol"] ?? "").split(",").map((item) => item.trim());
    const ticket = protocols.find((item) => /^ticket\.[A-Za-z0-9_-]{43}$/.test(item))?.slice(7);
    const key = request.headers["sec-websocket-key"];
    // Browsers use the configured web origin; React Native uses the API host or may omit Origin.
    if (!allowedOrigin(request.headers.origin, origin, request.headers.host) ||
      request.headers.upgrade?.toLowerCase() !== "websocket" ||
      request.headers["sec-websocket-version"] !== "13" || typeof key !== "string" ||
      Buffer.from(key, "base64").length !== 16 || !protocols.includes("sudoku.v1") || !ticket) {
      return reject(socket, HttpStatus.UNAUTHORIZED, "Unauthorized");
    }
    const access = consumeSocketTicket(id, ticket);
    if (!access) return reject(socket, HttpStatus.UNAUTHORIZED, "Unauthorized");
    const { seat, roomId } = access;
    const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 ${HttpStatus.SWITCHING_PROTOCOLS} Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: sudoku.v1\r\n\r\n`);
    socket.setKeepAlive(true);
    const peer: Peer = { socket, seat, queued: [], input: Buffer.alloc(0) };
    const room = rooms.get(roomId) ?? new Set<Peer>();
    const wasConnected = [...room].some((member) => member.seat === seat);
    room.add(peer);
    rooms.set(roomId, room);
    peers.add(peer);
    socket.on("data", (chunk: Buffer) => readFrames(peer, chunk));
    socket.on("close", () => {
      peers.delete(peer);
      room.delete(peer);
      if (room.size === 0) rooms.delete(roomId);
      if (![...room].some((member) => member.seat === seat)) {
        publish(roomId, { type: "player.presence", seat, connected: false });
      }
    });
    socket.on("error", () => socket.destroy());
    if (head.length) readFrames(peer, head);
    void getSnapshot(id, seat).then((snapshot) => {
      if (socket.destroyed) return;
      const event = { type: "room.snapshot", snapshot, connectedSeats: connectedSeats(room) };
      if (!writeFrame(socket, 1, Buffer.from(JSON.stringify(event)))) return;
      peer.gameId = snapshot.id;
      for (const event of peer.queued) send(peer, event);
      peer.queued = [];
      if (!wasConnected && !socket.destroyed) publish(roomId, { type: "player.presence", seat, connected: true });
    }).catch((error: unknown) => {
      app.log.error({ errorType: error instanceof Error ? error.name : typeof error }, "Room snapshot failed");
      socket.destroy();
    });
  };
  app.server.on("upgrade", upgrade);
  app.addHook("preClose", async () => {
    clearInterval(heartbeat);
    app.server.off("upgrade", upgrade);
    for (const peer of peers) peer.socket.destroy();
  });
}
