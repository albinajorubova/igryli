import { z } from "zod";

export const sessionModeSchema = z.enum(["solo", "duo"]);
export type SessionMode = z.infer<typeof sessionModeSchema>;
