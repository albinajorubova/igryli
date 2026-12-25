import { playerSeatSchema, ROOM_MOVE_LIMIT, roomMoveSchema, type Board, type CellMoveAck, type CellMoveCommand, type Difficulty, type GameSettings, type PlayerSeat } from "@sudoku/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { gameError } from "../../lib/http-error";
import { parseGameRecord, type GameRecord } from "./game.record";
import { prepareMove } from "./move-rules";
import { HttpStatus } from "../../lib/http-status";

export const gameRepository = {
  async create(input: { puzzle: Board; solution: Board; difficulty: Difficulty }, settings: GameSettings, credentialHash?: string, accountId?: string) {
    const game = await prisma.game.create({
      data: {
        puzzle: input.puzzle,
        solution: input.solution,
        board: input.puzzle,
        difficulty: input.difficulty,
        settings,
        ...(credentialHash ? { players: { create: { seat: 1, credentialHash, accountId } } } : {}),
      },
    });
    return parseGameRecord(game);
  },

  async createDuo(input: { puzzle: Board; solution: Board; difficulty: Difficulty }, settings: GameSettings, credentialHash: string, inviteTokenHash: string, accountId?: string) {
    const game = await prisma.$transaction(async (tx) => {
      const room = await tx.room.create({ data: {
        inviteTokenHash, players: { create: { seat: 1, credentialHash, accountId } },
      } });
      return tx.game.create({ data: {
        id: room.id, puzzle: input.puzzle, solution: input.solution, board: input.puzzle,
        difficulty: input.difficulty, settings, mode: "duo",
        room: { connect: { id: room.id } }, currentInRoom: { connect: { id: room.id } },
      } });
    });
    return parseGameRecord(game);
  },

  async findRoom(id: string) {
    return prisma.room.findUnique({ where: { id } });
  },

  async replayInRoom(roomId: string, original: { id: string; puzzle: Board; solution: Board; difficulty: Difficulty }, settings: GameSettings) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${roomId} FOR UPDATE`;
      const room = await tx.room.findUnique({ where: { id: roomId }, include: { currentGame: true } });
      if (!room?.currentGame) return null;
      if (room.currentGame.id !== original.id) return { game: parseGameRecord(room.currentGame), created: false };
      const { puzzle, solution, difficulty } = original;
      const game = await tx.game.create({ data: { puzzle, solution, difficulty, settings, roomId, mode: "duo", board: puzzle } });
      await tx.room.update({ where: { id: roomId }, data: { currentGameId: game.id } });
      return { game: parseGameRecord(game), created: true };
    });
  },

  async findById(id: string) {
    const game = await prisma.game.findUnique({ where: { id } });
    return game ? parseGameRecord(game) : null;
  },

  async findPlayer(scopeId: string, credentialHash: string) {
    return prisma.gamePlayer.findFirst({ where: { OR: [{ gameId: scopeId }, { roomId: scopeId }], credentialHash } });
  },

  async findAccountPlayer(scopeId: string, tokenHash: string) {
    return prisma.gamePlayer.findFirst({ where: {
      OR: [{ gameId: scopeId }, { roomId: scopeId }],
      account: { sessions: { some: { tokenHash, expiresAt: { gt: new Date() } } } },
    } });
  },

  async linkPlayer(scopeId: string, credentialHash: string, accountId: string) {
    try {
      const { count } = await prisma.gamePlayer.updateMany({
        where: { credentialHash, AND: [{ OR: [{ gameId: scopeId }, { roomId: scopeId }] }, { OR: [{ accountId: null }, { accountId }] }] },
        data: { accountId },
      });
      if (count) return "linked";
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "conflict";
      throw error;
    }
    return await gameRepository.findPlayer(scopeId, credentialHash) ? "conflict" : "forbidden";
  },

  async findPlayers(scopeId: string) {
    return prisma.gamePlayer.findMany({ where: { OR: [{ gameId: scopeId }, { roomId: scopeId }] }, orderBy: { seat: "asc" } });
  },

  async findRoomMoves(game: GameRecord) {
    const moves = await prisma.gameMove.findMany({
      where: { OR: [
        { gameId: game.id, revision: { lte: game.revision } },
        ...(game.roomId ? [{ gameId: { not: game.id }, game: { roomId: game.roomId } }] : []),
      ] },
      orderBy: [{ createdAt: "desc" }, { gameId: "desc" }, { revision: "desc" }],
      take: ROOM_MOVE_LIMIT,
      select: { gameId: true, revision: true, actorSeat: true, row: true, col: true, value: true },
    });
    return moves.map((move) => roomMoveSchema.parse(move));
  },

  async findCompletionTime(gameId: string, revision: number) {
    const move = await prisma.gameMove.findFirst({
      where: { gameId, revision, isComplete: true },
      select: { createdAt: true },
    });
    return move?.createdAt;
  },

  async claimSecondSeat(roomId: string, inviteTokenHash: string, credentialHash: string, accountId?: string) {
    try {
      return await prisma.$transaction(async (tx) => {
        const claim = await tx.room.updateMany({
          where: { id: roomId, inviteTokenHash, inviteRedeemedAt: null },
          data: { inviteRedeemedAt: new Date() },
        });
        if (claim.count === 0) return false;
        await tx.gamePlayer.create({ data: { roomId, seat: 2, credentialHash, accountId } });
        return true;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw gameError(HttpStatus.CONFLICT, "game_already_linked", "Account or player key is already in this room");
      }
      throw error;
    }
  },

  async applyMove(id: string, seat: PlayerSeat, command: CellMoveCommand) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Game" WHERE id = ${id} FOR UPDATE`;
      const stored = await tx.game.findUnique({ where: { id } });
      if (!stored) return { kind: "missing" as const };
      const game = parseGameRecord(stored);
      const previous = await tx.gameMove.findUnique({
        where: { gameId_mutationId: { gameId: id, mutationId: command.mutationId } },
      });
      if (previous) {
        if (previous.actorSeat !== seat || previous.row !== command.row || previous.col !== command.col ||
            previous.value !== command.value || previous.expectedValue !== command.expectedValue) {
          return { kind: "reused" as const };
        }
        const ack: CellMoveAck = {
          mutationId: previous.mutationId, revision: previous.revision,
          actorSeat: playerSeatSchema.parse(previous.actorSeat), row: previous.row, col: previous.col,
          value: previous.value, isComplete: previous.isComplete, remainingLives: previous.remainingLives,
          ...(previous.isComplete ? { completedAt: previous.createdAt.toISOString() } : {}),
        };
        return { kind: "accepted" as const, ack, committed: false };
      }
      const movedAt = new Date();
      const prepared = prepareMove(game, command, movedAt.getTime());
      if (prepared.kind !== "accepted") return { kind: prepared.kind };
      const { board, isComplete, remainingLives } = prepared;
      const revision = game.revision + 1;
      await tx.game.update({ where: { id }, data: {
        board, revision, isComplete, remainingLives, updatedAt: movedAt, completedAt: isComplete ? movedAt : null,
      } });
      await tx.gameMove.create({ data: {
        gameId: id, mutationId: command.mutationId, actorSeat: seat,
        row: command.row, col: command.col, value: command.value,
        expectedValue: command.expectedValue, revision, isComplete, remainingLives, createdAt: movedAt,
      } });
      const ack: CellMoveAck = {
        mutationId: command.mutationId, revision, actorSeat: seat,
        row: command.row, col: command.col, value: command.value, isComplete, remainingLives,
        ...(isComplete ? { completedAt: movedAt.toISOString() } : {}),
      };
      return { kind: "accepted" as const, ack, committed: true };
    });
  },

  async saveBoard(id: string, board: Board, isComplete: boolean, revision: number) {
    const now = new Date();
    const [game] = await prisma.game.updateManyAndReturn({
      where: { id, mode: "solo", revision, isComplete: false },
      data: { board, isComplete, completedAt: isComplete ? now : null, updatedAt: now, revision: { increment: 1 } },
    });
    return game ? parseGameRecord(game) : null;
  },
};
