import {
  boardsEqual,
  generatePuzzle,
  evaluateBoard,
  findChangedGiven,
  isSolvedBoard,
  gameSettingsSchema,
  type Board,
  type CheckGameResult,
  type GameSettingsInput,
  type GameSettings,
  type Puzzle,
  type SessionMode,
  type PlayerSeat,
  type CellMoveCommand,
} from "@sudoku/shared";
import { HttpError, badRequest, gameError, notFound } from "../../lib/http-error";
import { toRoomSnapshot, toSoloSnapshot } from "./game.mapper";
import { gameRepository } from "./game.repository";
import type { GameRecord } from "./game.record";
import { issueSocketTicket } from "./socket-ticket";
import { publishRoomMove, refreshRoomConnections } from "./room-live";
import { newToken, requirePlayerSeat, tokenHash } from "./room-access";
import { lobbyService } from "./room-lobby";
import { HttpStatus } from "../../lib/http-status";

function authorizedSeat(game: GameRecord, credential?: string) {
  return requirePlayerSeat(game.roomId ?? game.id, credential);
}

async function snapshot(game: GameRecord, seat: PlayerSeat) {
  // Joining can update the room after the final move.
  const [players, completedAt, moves] = await Promise.all([
    gameRepository.findPlayers(game.roomId ?? game.id),
    game.isComplete ? game.completedAt ?? gameRepository.findCompletionTime(game.id, game.revision) : undefined,
    gameRepository.findRoomMoves(game),
  ]);
  return { ...toRoomSnapshot(game, players, seat, completedAt), moves };
}

async function invitedRoom(id: string, inviteHash: string) {
  const room = await gameRepository.findRoom(id);
  if (!room) {
    if (await gameRepository.findById(id)) throw gameError(HttpStatus.FORBIDDEN, "invalid_invite", "Invalid invite");
    throw notFound("Game");
  }
  if (room.inviteTokenHash !== inviteHash) throw gameError(HttpStatus.FORBIDDEN, "invalid_invite", "Invalid invite");
  return room;
}

async function getGame(id: string, history = false) {
  const game = await gameRepository.findById(id);
  if (!history && (!game || game.roomId === id)) {
    const room = await gameRepository.findRoom(id);
    if (room?.currentGameId && room.currentGameId !== id) return gameRepository.findById(room.currentGameId);
  }
  return game;
}

async function createFromPuzzle(puzzle: Puzzle, settings: GameSettings, mode: SessionMode, withCredential: boolean, accountId?: string) {
  if (mode === "duo") {
    const playerCredential = newToken();
    const inviteToken = newToken();
    const game = await gameRepository.createDuo(puzzle, settings, tokenHash(playerCredential), tokenHash(inviteToken), accountId);
    return { snapshot: await snapshot(game, 1), playerCredential, inviteToken };
  }
  const playerCredential = withCredential || accountId ? newToken() : undefined;
  const game = await gameRepository.create(puzzle, settings, playerCredential && tokenHash(playerCredential), accountId);
  const solo = toSoloSnapshot(game);
  return withCredential && playerCredential ? { snapshot: solo, playerCredential } : solo;
}

export const gameService = {
  async roomSnapshot(id: string, seat: PlayerSeat) {
    const game = await getGame(id);
    if (!game || game.mode !== "duo") throw notFound("Game");
    return snapshot(game, seat);
  },

  async create(input: GameSettingsInput, mode: SessionMode = "solo", withCredential = false, accountId?: string) {
    const settings = gameSettingsSchema.parse(input);
    return createFromPuzzle(generatePuzzle(settings.difficulty), settings, mode, withCredential, accountId);
  },

  async replay(id: string, credential?: string, accountId?: string) {
    const original = await gameRepository.findById(id);
    if (!original) throw notFound("Game");
    const seat = original.mode === "duo" ? await authorizedSeat(original, credential) : undefined;
    if (!original.isComplete) throw gameError(HttpStatus.CONFLICT, "game_not_complete", "Finish the game before replaying it");
    const settings = original.settings ?? gameSettingsSchema.parse({ difficulty: original.difficulty });
    if (seat) {
      if (!original.roomId) throw notFound("Game");
      const replay = await gameRepository.replayInRoom(original.roomId, original, settings);
      if (!replay) throw notFound("Game");
      if (replay.created) refreshRoomConnections(original.roomId);
      return { snapshot: await snapshot(replay.game, seat) };
    }
    return createFromPuzzle(original, settings, original.mode, true, accountId);
  },

  async linkToAccount(id: string, credential: string, accountId: string): Promise<void> {
    const game = await gameRepository.findById(id);
    const result = await gameRepository.linkPlayer(game?.roomId ?? id, tokenHash(credential), accountId);
    if (result === "forbidden") throw gameError(HttpStatus.FORBIDDEN, "game_link_forbidden", "Valid player credential required");
    if (result === "conflict") throw gameError(HttpStatus.CONFLICT, "game_already_linked", "Game seat or account is already linked");
  },

  async getById(id: string, credential?: string, history = false) {
    const game = await getGame(id, history);
    if (!game) {
      if (!history) return lobbyService.get(id, credential);
      throw notFound("Game");
    }
    if (game.mode === "solo") return toSoloSnapshot(game);
    return snapshot(game, await authorizedSeat(game, credential));
  },

  async prepareJoin(id: string, inviteToken: string) {
    const room = await invitedRoom(id, tokenHash(inviteToken));
    if (room.inviteRedeemedAt) throw gameError(HttpStatus.CONFLICT, "room_full", "Room is full");
    return { playerCredential: newToken() };
  },

  async join(id: string, inviteToken: string, credential?: string, confirm = false, accountId?: string) {
    const inviteHash = tokenHash(inviteToken);
    const room = await invitedRoom(id, inviteHash);
    const credentialHash = credential ? tokenHash(credential) : undefined;
    if (credentialHash) {
      const player = await gameRepository.findPlayer(id, credentialHash);
      if (player?.seat === 1 || player?.seat === 2) {
        const view = await gameService.getById(id, credential);
        return view.mode === "lobby" ? { lobby: view, created: false } : { snapshot: view, created: false };
      }
    }
    const playerCredential = confirm ? credential : newToken();
    if (!playerCredential) throw gameError(HttpStatus.UNAUTHORIZED, "unauthorized_player", "Player credential required");
    if (room.inviteRedeemedAt) throw gameError(HttpStatus.CONFLICT, "room_full", "Room is full");
    const claimHash = tokenHash(playerCredential);
    const claimed = await gameRepository.claimSecondSeat(id, inviteHash, claimHash, accountId);
    if (!claimed && (!confirm || (await gameRepository.findPlayer(id, claimHash))?.seat !== 2)) {
      throw gameError(HttpStatus.CONFLICT, "room_full", "Room is full");
    }
    const view = await gameService.getById(id, playerCredential);
    return {
      ...(view.mode === "lobby" ? { lobby: view } : { snapshot: view }),
      created: claimed, ...(confirm ? {} : { playerCredential }),
    };
  },

  async move(id: string, command: CellMoveCommand, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) throw notFound("Game");
    if (game.mode !== "duo") throw badRequest("Cell commands require a room");
    const seat = await authorizedSeat(game, credential);
    const result = await gameRepository.applyMove(id, seat, command);
    switch (result.kind) {
      case "accepted":
        if (result.committed) publishRoomMove(game.roomId ?? id, result.ack, id);
        return result.ack;
      case "missing": throw notFound("Game");
      case "reused": throw gameError(HttpStatus.CONFLICT, "mutation_id_reused", "Mutation ID was already used");
      case "complete": throw gameError(HttpStatus.CONFLICT, "game_complete", "Game is complete");
      case "expired": throw gameError(HttpStatus.CONFLICT, "game_complete", "Room timer expired");
      case "no_lives": throw gameError(HttpStatus.CONFLICT, "game_complete", "Room has no lives left");
      case "given": throw gameError(HttpStatus.UNPROCESSABLE_ENTITY, "immutable_given", "Given cells cannot be changed");
      case "unchanged": throw gameError(HttpStatus.UNPROCESSABLE_ENTITY, "unchanged_cell", "Cell already has this value");
      case "stale": {
        const latest = await gameRepository.findById(id);
        if (!latest) throw notFound("Game");
        throw new HttpError(HttpStatus.CONFLICT, "Cell value changed", "stale_cell", { snapshot: await snapshot(latest, seat) });
      }
    }
  },

  async socketTicket(id: string, credential?: string) {
    const game = await getGame(id);
    if (!game) throw notFound("Game");
    if (game.mode !== "duo") throw badRequest("Socket tickets require a room");
    return issueSocketTicket(id, await authorizedSeat(game, credential), game.roomId ?? id);
  },

  async save(id: string, board: Board, revision?: number, credential?: string) {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }
    if (game.mode === "duo") {
      await authorizedSeat(game, credential);
      throw gameError(HttpStatus.FORBIDDEN, "full_board_write_forbidden", "Full board writes are forbidden for rooms");
    }
    if (revision === undefined) throw badRequest("Board revision required");

    assertMatchesPuzzle(game.puzzle, board);

    const isComplete = isSolvedBoard(board, game.solution);
    const updated = await gameRepository.saveBoard(id, board, isComplete, revision);
    if (updated) return toSoloSnapshot(updated);

    const latest = await gameRepository.findById(id);
    if (!latest) throw notFound("Game");
    if (latest.mode === "solo" && (latest.revision > revision || latest.isComplete && latest.revision === revision) &&
      latest.isComplete === isComplete && boardsEqual(latest.board, board)) {
      return toSoloSnapshot(latest);
    }
    if (latest.isComplete) throw gameError(HttpStatus.CONFLICT, "game_complete", "Game is complete");
    throw gameError(HttpStatus.CONFLICT, "stale_board", "Board has changed since it was loaded");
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

    return evaluateBoard(game.puzzle, board, game.solution);
  },
};

function assertMatchesPuzzle(puzzle: Board, board: Board): void {
  if (findChangedGiven(puzzle, board)) throw badRequest("Given cells cannot be changed");
}
