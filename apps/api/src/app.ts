import cors from "@fastify/cors";
import Fastify, { errorCodes } from "fastify";
import { ZodError } from "zod";
import { config } from "./config";
import { HttpError } from "./lib/http-error";
import { accountRoutes } from "./modules/account/account.routes";
import { gameRoutes } from "./modules/game/game.routes";
import { gameService } from "./modules/game/game.service";
import { attachRoomLive } from "./modules/game/room-live";
import { HttpStatus } from "./lib/http-status";

export async function buildApp() {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: config.CORS_ORIGIN,
    methods: ["GET", "HEAD", "POST", "PATCH"],
  });

  app.get("/health", async () => ({ ok: true }));

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError || error instanceof errorCodes.FST_ERR_CTP_INVALID_JSON_BODY ||
        error instanceof errorCodes.FST_ERR_CTP_EMPTY_JSON_BODY) {
      return reply.status(HttpStatus.BAD_REQUEST).send({
        error: "validation_error",
        message: "Invalid request",
        details: error instanceof ZodError
          ? error.issues.map((issue) => ({ path: issue.path, message: issue.message }))
          : [{ path: [], message: "Invalid JSON body" }],
      });
    }

    if (error instanceof HttpError) {
      return reply.status(error.statusCode).send(error.code
        ? { error: error.code, message: error.message, ...error.payload }
        : { error: error.message });
    }

    app.log.error({ errorType: error instanceof Error ? error.name : typeof error }, "Unexpected API error");
    return reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send({ error: "internal_error", message: "Internal server error" });
  });

  await app.register(gameRoutes, { prefix: "/api" });
  await app.register(accountRoutes, { prefix: "/api" });
  attachRoomLive(app, config.CORS_ORIGIN, (id, seat) => gameService.roomSnapshot(id, seat));

  return app;
}
