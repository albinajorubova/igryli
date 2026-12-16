import { z } from "zod";
import { privateTokenSchema } from "./room";
import { difficultySchema } from "./game";

const emailSchema = z.string().trim().max(254).email().toLowerCase();
const usernameSchema = z.string().regex(/^[a-z0-9_]{3,24}$/);
const displayNameSchema = z.string().trim().min(1).max(64);

export const requestLoginCodeSchema = z.object({ email: emailSchema });
export const verifyLoginCodeSchema = requestLoginCodeSchema.extend({
  code: z.string().regex(/^[0-9]{8}$/),
});

export const accountProfileUpdateSchema = z.object({
  username: z.string().trim().toLowerCase().pipe(usernameSchema),
  displayName: displayNameSchema,
});
export type AccountProfileUpdate = z.infer<typeof accountProfileUpdateSchema>;

export const accountProfileSchema = z.object({
  id: z.string().min(1),
  email: emailSchema,
  username: usernameSchema.nullable(),
  displayName: displayNameSchema.nullable(),
});
export type AccountProfile = z.infer<typeof accountProfileSchema>;

export const accountSessionTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const accountEmptyResponseSchema = z.undefined();
export const linkAccountGameSchema = z.object({ playerCredential: privateTokenSchema }).strict();
export const accountGamesSchema = z.array(z.object({
  id: z.string(),
  roomId: z.string().nullable(),
  difficulty: difficultySchema,
  isComplete: z.boolean(),
  createdAt: z.string().datetime(),
}).strict());
export type AccountGame = z.infer<typeof accountGamesSchema>[number];
export const accountLoginResponseSchema = z.object({
  account: accountProfileSchema,
  token: accountSessionTokenSchema,
  expiresAt: z.string().datetime(),
});
