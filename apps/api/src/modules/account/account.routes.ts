import type { FastifyInstance } from "fastify";
import {
  accountLoginResponseSchema,
  accountProfileSchema,
  accountProfileUpdateSchema,
  accountSessionTokenSchema,
  requestLoginCodeSchema,
  verifyLoginCodeSchema,
} from "@sudoku/shared";
import { HttpError } from "../../lib/http-error";
import { accountService } from "./account.service";

function sessionToken(header?: string): string {
  const token = accountSessionTokenSchema.safeParse(header?.startsWith("Bearer ") ? header.slice(7) : undefined);
  if (!token.success) throw new HttpError(401, "Account session required", "account_session_required");
  return token.data;
}

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
  });

  app.post("/account/login-code", async (request, reply) => {
    const { email } = requestLoginCodeSchema.parse(request.body);
    await accountService.requestCode(email);
    return reply.code(204).send();
  });

  app.post("/account/login", async (request) => {
    const { email, code } = verifyLoginCodeSchema.parse(request.body);
    return accountLoginResponseSchema.parse(await accountService.verifyCode(email, code));
  });

  app.get("/account", async (request) => {
    return accountProfileSchema.parse(await accountService.getProfile(sessionToken(request.headers.authorization)));
  });

  app.patch("/account", async (request) => {
    const token = sessionToken(request.headers.authorization);
    const data = accountProfileUpdateSchema.parse(request.body);
    return accountProfileSchema.parse(await accountService.updateProfile(token, data));
  });

  app.post("/account/logout", async (request, reply) => {
    await accountService.logout(sessionToken(request.headers.authorization));
    return reply.code(204).send();
  });
}
