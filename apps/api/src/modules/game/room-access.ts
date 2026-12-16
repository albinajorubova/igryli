import { createHash, randomBytes } from "node:crypto";
import type { PlayerSeat } from "@sudoku/shared";
import { gameError } from "../../lib/http-error";
import { gameRepository } from "./game.repository";
import { HttpStatus } from "../../lib/http-status";

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function requirePlayerSeat(scopeId: string, credential?: string): Promise<PlayerSeat> {
  if (!credential) throw gameError(HttpStatus.UNAUTHORIZED, "unauthorized_player", "Player credential required");
  const hash = tokenHash(credential);
  const player = await gameRepository.findPlayer(scopeId, hash) ?? await gameRepository.findAccountPlayer(scopeId, hash);
  if (player?.seat !== 1 && player?.seat !== 2) throw gameError(HttpStatus.UNAUTHORIZED, "unauthorized_player", "Invalid player credential");
  return player.seat;
}
