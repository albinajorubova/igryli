import type { Game } from "@prisma/client";
import { boardSchema, difficultySchema } from "@sudoku/shared";
import { z } from "zod";

const gameRecordSchema = z.object({
  id: z.string(),
  puzzle: boardSchema,
  board: boardSchema,
  solution: boardSchema,
  difficulty: difficultySchema,
  isComplete: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type GameRecord = z.infer<typeof gameRecordSchema>;

/** Validates untyped Prisma JSON before it enters game logic. */
export function parseGameRecord(game: Game): GameRecord {
  const parsed = gameRecordSchema.safeParse(game);
  if (!parsed.success) {
    throw new Error("Invalid persisted game data", { cause: parsed.error });
  }
  return parsed.data;
}
