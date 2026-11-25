import { boardsEqual, cloneBoard, isFilled, playerSeatSchema, type Board, type CellMoveAck, type CellMoveCommand, type Difficulty, type PlayerSeat } from "@sudoku/shared";
import { prisma } from "../../lib/prisma";
import { parseGameRecord } from "./game.record";

export const gameRepository = {
  async create(input: { puzzle: Board; solution: Board; difficulty: Difficulty }) {
    const game = await prisma.game.create({
      data: {
        puzzle: input.puzzle,
        solution: input.solution,
        board: input.puzzle,
        difficulty: input.difficulty,
      },
    });
    return parseGameRecord(game);
  },

  async createDuo(input: { puzzle: Board; solution: Board; difficulty: Difficulty }, credentialHash: string, inviteTokenHash: string) {
    const game = await prisma.game.create({
      data: {
        puzzle: input.puzzle,
        solution: input.solution,
        board: input.puzzle,
        difficulty: input.difficulty,
        mode: "duo",
        inviteTokenHash,
        players: { create: { seat: 1, credentialHash } },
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

  async findPlayers(gameId: string) {
    return prisma.gamePlayer.findMany({ where: { gameId }, orderBy: { seat: "asc" } });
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
          value: previous.value, isComplete: previous.isComplete,
        };
        return { kind: "accepted" as const, ack, committed: false };
      }
      if (game.isComplete) return { kind: "complete" as const };
      if (game.puzzle[command.row][command.col] !== 0) return { kind: "given" as const };
      if (game.board[command.row][command.col] !== command.expectedValue) return { kind: "stale" as const };

      const board = cloneBoard(game.board);
      board[command.row][command.col] = command.value;
      const isComplete = isFilled(board) && boardsEqual(board, game.solution);
      const revision = game.revision + 1;
      await tx.game.update({ where: { id }, data: { board, revision, isComplete } });
      await tx.gameMove.create({ data: {
        gameId: id, mutationId: command.mutationId, actorSeat: seat,
        row: command.row, col: command.col, value: command.value,
        expectedValue: command.expectedValue, revision, isComplete,
      } });
      const ack: CellMoveAck = {
        mutationId: command.mutationId, revision, actorSeat: seat,
        row: command.row, col: command.col, value: command.value, isComplete,
      };
      return { kind: "accepted" as const, ack, committed: true };
    });
  },

  async saveBoard(id: string, board: Board, isComplete: boolean) {
    const game = await prisma.game.update({
      where: { id },
      data: { board, isComplete },
    });
    return parseGameRecord(game);
  },
};
