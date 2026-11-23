import cors from "@fastify/cors";
import Fastify from "fastify";
import { ZodError } from "zod";
import { config } from "./config";
import { HttpError } from "./lib/http-error";
import { gameRoutes } from "./modules/game/game.routes";

export async function buildApp() {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: config.CORS_ORIGIN,
    methods: ["GET", "HEAD", "POST", "PATCH"],
  });

  app.get("/health", async () => ({ ok: true }));

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: "validation_error",
        message: "Invalid request",
        details: error.issues.map((issue) => ({ path: issue.path, message: issue.message })),
      });
    }

    if (error instanceof HttpError) {
      return reply.status(error.statusCode).send(error.code
        ? { error: error.code, message: error.message, ...error.payload }
        : { error: error.message });
    }

    app.log.error({ errorType: error instanceof Error ? error.name : typeof error }, "Unexpected API error");
    return reply.status(500).send({ error: "internal_error", message: "Internal server error" });
  });

  await app.register(gameRoutes, { prefix: "/api" });

  return app;
}
