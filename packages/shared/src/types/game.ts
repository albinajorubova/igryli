import { z } from "zod";
import { boardSchema, positionSchema, type Board } from "./board";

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

export const gameRevisionSchema = z.number().int().nonnegative().max(2_147_483_647);
export type GameRevision = z.infer<typeof gameRevisionSchema>;

export const gameDtoSchema = z.object({
  id: z.string(),
  puzzle: boardSchema,
  board: boardSchema,
  difficulty: difficultySchema,
  revision: gameRevisionSchema,
  isComplete: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
}).strict();

export type GameDto = z.infer<typeof gameDtoSchema>;

export const saveGameBodySchema = z.object({
  board: boardSchema,
  revision: gameRevisionSchema,
}).strict();

export const checkGameBodySchema = z.object({
  board: boardSchema,
}).strict();

export const checkGameResultSchema = z.object({
  isComplete: z.boolean(),
  isCorrect: z.boolean(),
  hasConflicts: z.boolean(),
  correctCells: z.array(positionSchema.strict()),
  incorrectCells: z.array(positionSchema.strict()),
}).strict();

export type CheckGameResult = z.infer<typeof checkGameResultSchema>;
