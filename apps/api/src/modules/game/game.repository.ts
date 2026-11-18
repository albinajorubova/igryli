import type { Board, Difficulty } from "@sudoku/shared";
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

  async findById(id: string) {
    const game = await prisma.game.findUnique({ where: { id } });
    return game ? parseGameRecord(game) : null;
  },

  async saveBoard(id: string, board: Board, isComplete: boolean) {
    const game = await prisma.game.update({
      where: { id },
      data: { board, isComplete },
    });
    return parseGameRecord(game);
  },
};
