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
        details: error.issues,
      });
    }

    if (error instanceof HttpError) {
      return reply.status(error.statusCode).send({ error: error.message });
    }

    app.log.error(error);
    return reply.status(500).send({ error: "Internal server error" });
  });

  await app.register(gameRoutes, { prefix: "/api" });

  return app;
}
