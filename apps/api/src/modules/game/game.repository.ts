import type { Board, Difficulty } from "@sudoku/shared";
import { prisma } from "../../lib/prisma";

export const gameRepository = {
  create(input: { puzzle: Board; solution: Board; difficulty: Difficulty }) {
    return prisma.game.create({
      data: {
        puzzle: input.puzzle,
        solution: input.solution,
        board: input.puzzle,
        difficulty: input.difficulty,
      },
    });
  },

  findById(id: string) {
    return prisma.game.findUnique({ where: { id } });
  },

  saveBoard(id: string, board: Board, isComplete: boolean) {
    return prisma.game.update({
      where: { id },
      data: { board, isComplete },
    });
  },
};
