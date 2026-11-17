import { z } from "zod";
import { boardSchema, type Board } from "./board";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const difficultySchema = z.enum(DIFFICULTIES);

export const GIVEN_COUNTS: Record<Difficulty, number> = {
  easy: 40,
  medium: 32,
  hard: 26,
};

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
};
