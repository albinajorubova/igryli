import type { FastifyInstance } from "fastify";
import {
  accountLoginResponseSchema,
  accountGamesSchema,
  accountProfileSchema,
  accountProfileUpdateSchema,
  accountSessionTokenSchema,
  linkAccountGameSchema,
  requestLoginCodeSchema,
  verifyLoginCodeSchema,
} from "@sudoku/shared";
import { z } from "zod";
import { HttpError } from "../../lib/http-error";
import { gameService } from "../game/game.service";
import { accountService } from "./account.service";
import { HttpStatus } from "../../lib/http-status";

function sessionToken(header?: string): string {
  const token = accountSessionTokenSchema.safeParse(header?.startsWith("Bearer ") ? header.slice(7) : undefined);
  if (!token.success) throw new HttpError(HttpStatus.UNAUTHORIZED, "Account session required", "account_session_required");
  return token.data;
}

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
  });

  app.post("/account/login-code", async (request, reply) => {
    const { email } = requestLoginCodeSchema.parse(request.body);
    await accountService.requestCode(email);
    return reply.code(HttpStatus.NO_CONTENT).send();
  });

  app.post("/account/login", async (request) => {
    const { email, code } = verifyLoginCodeSchema.parse(request.body);
    return accountLoginResponseSchema.parse(await accountService.verifyCode(email, code));
  });

  app.get("/account", async (request) => {
    return accountProfileSchema.parse(await accountService.getProfile(sessionToken(request.headers.authorization)));
  });

  app.get("/account/games", async (request) => {
    const { id } = await accountService.getProfile(sessionToken(request.headers.authorization));
    return accountGamesSchema.parse(await accountService.listGames(id));
  });

  app.patch("/account", async (request) => {
    const token = sessionToken(request.headers.authorization);
    const data = accountProfileUpdateSchema.parse(request.body);
    return accountProfileSchema.parse(await accountService.updateProfile(token, data));
  });

  app.post("/account/logout", async (request, reply) => {
    await accountService.logout(sessionToken(request.headers.authorization));
    return reply.code(HttpStatus.NO_CONTENT).send();
  });

  app.post("/account/games/:id", async (request, reply) => {
    const token = sessionToken(request.headers.authorization);
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const { playerCredential } = linkAccountGameSchema.parse(request.body);
    const account = await accountService.getProfile(token);
    await gameService.linkToAccount(id, playerCredential, account.id);
    return reply.code(HttpStatus.NO_CONTENT).send();
  });
}
