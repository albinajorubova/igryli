import {
  boardsEqual,
  generatePuzzle,
  hasConflicts,
  findChangedGiven,
  isFilled,
  type Board,
  type CheckGameResult,
  type Difficulty,
  type Position,
  type GameMode,
  type PlayerSeat,
  type CellMoveCommand,
} from "@sudoku/shared";
import { createHash, randomBytes } from "node:crypto";
import { HttpError, badRequest, gameError, notFound } from "../../lib/http-error";
import { toRoomSnapshot, toSoloSnapshot } from "./game.mapper";
import { gameRepository } from "./game.repository";
import type { GameRecord } from "./game.record";
import { issueSocketTicket } from "./socket-ticket";
import { publishRoomMove } from "./room-live";

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function authorizedSeat(game: GameRecord, credential?: string): Promise<PlayerSeat> {
  if (!credential) throw gameError(401, "unauthorized_player", "Player credential required");
  const player = await gameRepository.findPlayer(game.id, tokenHash(credential));
  if (player?.seat !== 1 && player?.seat !== 2) {
    throw gameError(401, "unauthorized_player", "Invalid player credential");
  }
  return player.seat;
}

async function snapshot(game: GameRecord, seat: PlayerSeat) {
  const players = await gameRepository.findPlayers(game.id);
  return toRoomSnapshot(game, players, seat);
}

export const gameService = {
  async roomSnapshot(id: string, seat: PlayerSeat) {
    const game = await gameRepository.findById(id);
    if (!game || game.mode !== "duo") throw notFound("Game");
    return snapshot(game, seat);
  },

  async create(difficulty: Difficulty, mode: GameMode = "solo") {
    const generated = generatePuzzle(difficulty);
    if (mode === "duo") {
      const playerCredential = newToken();
      const inviteToken = newToken();
      const game = await gameRepository.createDuo(generated, tokenHash(playerCredential), tokenHash(inviteToken));
      return { snapshot: await snapshot(game, 1), playerCredential, inviteToken };
    }
    const game = await gameRepository.create(generated);
    return toSoloSnapshot(game);
  },

  async getById(id: string, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }
    if (game.mode === "solo") return toSoloSnapshot(game);
    return snapshot(game, await authorizedSeat(game, credential));
  },

  async join(id: string, inviteToken: string, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) throw notFound("Game");
    if (game.mode !== "duo" || game.inviteTokenHash !== tokenHash(inviteToken)) {
      throw gameError(403, "invalid_invite", "Invalid invite");
    }
    if (credential) {
      const player = await gameRepository.findPlayer(id, tokenHash(credential));
      if (player?.seat === 1 || player?.seat === 2) {
        return { snapshot: await snapshot(game, player.seat), created: false };
      }
    }
    if (game.inviteRedeemedAt) throw gameError(409, "room_full", "Room is full");
    const playerCredential = newToken();
    const claimed = await gameRepository.claimSecondSeat(id, tokenHash(inviteToken), tokenHash(playerCredential));
    if (!claimed) throw gameError(409, "room_full", "Room is full");
    return { snapshot: await snapshot(game, 2), playerCredential, created: true };
  },

  async move(id: string, command: CellMoveCommand, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) throw notFound("Game");
    if (game.mode !== "duo") throw badRequest("Cell commands require a room");
    const seat = await authorizedSeat(game, credential);
    const result = await gameRepository.applyMove(id, seat, command);
    switch (result.kind) {
      case "accepted":
        if (result.committed) publishRoomMove(id, result.ack);
        return result.ack;
      case "missing": throw notFound("Game");
      case "reused": throw gameError(409, "mutation_id_reused", "Mutation ID was already used");
      case "complete": throw gameError(409, "game_complete", "Game is complete");
      case "given": throw gameError(422, "immutable_given", "Given cells cannot be changed");
      case "stale": {
        const latest = await gameRepository.findById(id);
        if (!latest) throw notFound("Game");
        throw new HttpError(409, "Cell value changed", "stale_cell", { snapshot: await snapshot(latest, seat) });
      }
    }
  },

  async socketTicket(id: string, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) throw notFound("Game");
    if (game.mode !== "duo") throw badRequest("Socket tickets require a room");
    return issueSocketTicket(id, await authorizedSeat(game, credential));
  },

  async save(id: string, board: Board, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }
    if (game.mode === "duo") {
      await authorizedSeat(game, credential);
      throw gameError(403, "full_board_write_forbidden", "Full board writes are forbidden for rooms");
    }

    assertMatchesPuzzle(game.puzzle, board);

    const isComplete = isFilled(board) && boardsEqual(board, game.solution);
    const updated = await gameRepository.saveBoard(id, board, isComplete);
    return toSoloSnapshot(updated);
  },

  async check(id: string, board?: Board, credential?: string): Promise<CheckGameResult> {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }

    if (game.mode === "duo") {
      await authorizedSeat(game, credential);
      if (board) throw badRequest("A room check cannot include a board");
      board = game.board;
    } else if (!board) {
      throw badRequest("Board required");
    }
    assertMatchesPuzzle(game.puzzle, board);

    const conflicts = hasConflicts(board);
    const complete = isFilled(board);
    const correct = complete && boardsEqual(board, game.solution);
    const correctCells: Position[] = [];
    const incorrectCells: Position[] = [];
    const solution = game.solution;
    const puzzle = game.puzzle;
    for (let row = 0; row < board.length; row += 1) {
      for (let col = 0; col < board[row].length; col += 1) {
        if (puzzle[row][col] !== 0 || board[row][col] === 0) continue;
        (board[row][col] === solution[row][col] ? correctCells : incorrectCells).push({ row, col });
      }
    }

    if (correct && !game.isComplete) {
      await gameRepository.saveBoard(id, board, true);
    }

    return {
      isComplete: complete,
      isCorrect: correct,
      hasConflicts: conflicts,
      correctCells,
      incorrectCells,
    };
  },
};

function assertMatchesPuzzle(puzzle: Board, board: Board): void {
  if (findChangedGiven(puzzle, board)) throw badRequest("Given cells cannot be changed");
}
