import { playerSeatSchema, type Board, type CellMoveAck, type CellMoveCommand, type Difficulty, type GameSettings, type PlayerSeat } from "@sudoku/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { parseGameRecord } from "./game.record";
import { prepareMove } from "./move-rules";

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
    const game = await prisma.game.create({
      data: {
        puzzle: input.puzzle,
        solution: input.solution,
        board: input.puzzle,
        difficulty: input.difficulty,
        settings,
        mode: "duo",
        inviteTokenHash,
        players: { create: { seat: 1, credentialHash, accountId } },
      },
    });
    return parseGameRecord(game);
  },

  async findById(id: string) {
    const game = await prisma.game.findUnique({ where: { id } });
    return game ? parseGameRecord(game) : null;
  },

  async findPlayer(gameId: string, credentialHash: string) {
    return prisma.gamePlayer.findFirst({ where: { gameId, credentialHash } });
  },

  async linkPlayer(gameId: string, credentialHash: string, accountId: string) {
    try {
      const { count } = await prisma.gamePlayer.updateMany({
        where: { gameId, credentialHash, OR: [{ accountId: null }, { accountId }] },
        data: { accountId },
      });
      if (count) return "linked";
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "conflict";
      throw error;
    }
    return await gameRepository.findPlayer(gameId, credentialHash) ? "conflict" : "forbidden";
  },

  async findPlayers(gameId: string) {
    return prisma.gamePlayer.findMany({ where: { gameId }, orderBy: { seat: "asc" } });
  },

  async findCompletionTime(gameId: string, revision: number) {
    const move = await prisma.gameMove.findFirst({
      where: { gameId, revision, isComplete: true },
      select: { createdAt: true },
    });
    return move?.createdAt;
  },

  async claimSecondSeat(gameId: string, inviteTokenHash: string, credentialHash: string) {
    return prisma.$transaction(async (tx) => {
      const claim = await tx.game.updateMany({
        where: { id: gameId, mode: "duo", inviteTokenHash, inviteRedeemedAt: null },
        data: { inviteRedeemedAt: new Date() },
      });
      if (claim.count === 0) return false;
      await tx.gamePlayer.create({ data: { gameId, seat: 2, credentialHash } });
      return true;
    });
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
