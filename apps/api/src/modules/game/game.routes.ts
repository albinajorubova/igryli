import type { FastifyInstance } from "fastify";
import { checkGameBodySchema, createGameBodySchema, saveGameBodySchema } from "@sudoku/shared";
import { z } from "zod";
import { gameService } from "./game.service";

const idParamsSchema = z.object({
  id: z.string().min(1),
});

export async function gameRoutes(app: FastifyInstance): Promise<void> {
  app.post("/games", async (request, reply) => {
    const body = createGameBodySchema.parse(request.body);
    const game = await gameService.create(body.difficulty);
    return reply.code(201).send(game);
  });

  app.get("/games/:id", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    return gameService.getById(id);
  });

  app.patch("/games/:id", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = saveGameBodySchema.parse(request.body);
    return gameService.save(id, body.board);
  });

  app.post("/games/:id/check", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = checkGameBodySchema.parse(request.body);
    return gameService.check(id, body.board);
  });
}
