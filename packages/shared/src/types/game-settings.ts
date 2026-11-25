import { z } from "zod";
import { difficultySchema } from "./game";

export const playModeSchema = z.enum(["relaxed", "timed", "lives"]);
export type PlayMode = z.infer<typeof playModeSchema>;

export const feedbackModeSchema = z.enum(["off", "always", "check"]);
export type FeedbackMode = z.infer<typeof feedbackModeSchema>;
export const MAX_LIVES = 3;

export const gameSettingsSchema = z.object({
  difficulty: difficultySchema.default("easy"),
  playMode: playModeSchema.default("relaxed"),
  feedbackMode: feedbackModeSchema.default("off"),
  hints: z.boolean().default(false),
}).strict().refine(({ playMode, feedbackMode, hints }) =>
  playMode === "lives"
    ? feedbackMode === "always" && !hints
    : feedbackMode !== "always" && (!hints || feedbackMode === "check"),
  { message: "Unsupported game settings" },
);
export type GameSettings = z.infer<typeof gameSettingsSchema>;
export type GameSettingsInput = z.input<typeof gameSettingsSchema>;
