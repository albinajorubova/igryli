import type { Game } from "@prisma/client";
import { boardSchema, difficultySchema, sessionModeSchema, gameRevisionSchema, gameSettingsSchema, MAX_LIVES } from "@sudoku/shared";
import { z } from "zod";

const gameRecordSchema = z.object({
  id: z.string(),
  puzzle: boardSchema,
  board: boardSchema,
  solution: boardSchema,
  difficulty: difficultySchema,
  settings: gameSettingsSchema.nullable().default(null),
  remainingLives: z.number().int().min(0).max(MAX_LIVES).default(MAX_LIVES),
  mode: sessionModeSchema.default("solo"),
  revision: gameRevisionSchema.default(0),
  inviteTokenHash: z.string().nullable().default(null),
  inviteRedeemedAt: z.date().nullable().default(null),
  isComplete: z.boolean(),
  completedAt: z.date().nullish(),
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
