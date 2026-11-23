import { createHash, randomBytes } from "node:crypto";
import type { PlayerSeat, SocketTicketResponse } from "@sudoku/shared";

const tickets = new Map<string, { gameId: string; seat: PlayerSeat; expiresAt: number }>();
const lifetimeMs = 30_000;

function hash(ticket: string): string {
  return createHash("sha256").update(ticket).digest("hex");
}

export function issueSocketTicket(gameId: string, seat: PlayerSeat): SocketTicketResponse {
  const now = Date.now();
  for (const [key, value] of tickets) {
    if (value.expiresAt <= now) tickets.delete(key);
  }
  const ticket = randomBytes(32).toString("base64url");
  const expiresAt = now + lifetimeMs;
  tickets.set(hash(ticket), { gameId, seat, expiresAt });
  return { ticket, expiresAt: new Date(expiresAt).toISOString() };
}

/** Removes a ticket on first use, including an expired or wrong-room attempt. */
export function consumeSocketTicket(gameId: string, ticket: string): PlayerSeat | null {
  const key = hash(ticket);
  const stored = tickets.get(key);
  tickets.delete(key);
  return stored && stored.gameId === gameId && stored.expiresAt > Date.now() ? stored.seat : null;
}
