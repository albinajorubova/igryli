import { z } from "zod";
import { boardSchema, type Board, type Position } from "./board";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const difficultySchema = z.enum(DIFFICULTIES);

export const GIVEN_COUNTS: Record<Difficulty, number> = {
  easy: 40,
  medium: 32,
  hard: 26,
};

/** A generous time budget based on empty cells and squared clue-density cost, rounded to five minutes. */
export function timeLimitSeconds(difficulty: Difficulty): number {
  const givens = GIVEN_COUNTS[difficulty];
  const seconds = (81 - givens) * 18 * (GIVEN_COUNTS.easy / givens) ** 2;
  return Math.ceil(seconds / 300) * 300;
}

export type Puzzle = {
  puzzle: Board;
  solution: Board;
  difficulty: Difficulty;
};

export const gameDtoSchema = z.object({
  id: z.string(),
  puzzle: boardSchema,
  board: boardSchema,
  difficulty: difficultySchema,
  isComplete: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type GameDto = z.infer<typeof gameDtoSchema>;

export const createGameBodySchema = z.object({
  difficulty: difficultySchema,
});

export const saveGameBodySchema = z.object({
  board: boardSchema,
});

export const checkGameBodySchema = z.object({
  board: boardSchema,
});

export type CheckGameResult = {
  isComplete: boolean;
  isCorrect: boolean;
  hasConflicts: boolean;
  correctCells: Position[];
  incorrectCells: Position[];
};
