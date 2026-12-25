import type { FastifyInstance } from "fastify";
import { cellMoveCommandSchema, checkGameBodySchema, createGameRequestSchema, duoCheckRequestSchema, gameViewRequestSchema, joinGameRequestSchema, replayGameRequestSchema, replayGameResponseSchema, roomLobbyActionSchema, roomLobbyCreateResponseSchema, roomLobbySchema, saveGameBodySchema } from "@sudoku/shared";
import { z } from "zod";
import { accountService } from "../account/account.service";
import { gameService } from "./game.service";
import { lobbyService } from "./room-lobby";
import { HttpStatus } from "../../lib/http-status";

const idParamsSchema = z.object({
  id: z.string().min(1),
});

function bearer(header?: string): string | undefined {
  return /^Bearer [A-Za-z0-9_-]{43}$/.test(header ?? "") ? header?.slice(7) : undefined;
}

async function creatorAccountId(header?: string): Promise<string | undefined> {
  return header === undefined ? undefined : (await accountService.getProfile(bearer(header))).id;
}

export async function gameRoutes(app: FastifyInstance): Promise<void> {
  app.post("/rooms", async (request, reply) => {
    z.object({}).strict().parse(request.body ?? {});
    const created = await lobbyService.create(await creatorAccountId(request.headers.authorization));
    return reply.header("Cache-Control", "no-store").code(HttpStatus.CREATED).send(roomLobbyCreateResponseSchema.parse(created));
  });

  app.get("/rooms/:id", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    reply.header("Cache-Control", "no-store");
    return roomLobbySchema.parse(await lobbyService.get(id, bearer(request.headers.authorization)));
  });

  app.post("/rooms/:id/actions", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const action = roomLobbyActionSchema.parse(request.body);
    reply.header("Cache-Control", "no-store");
    return roomLobbySchema.parse(await lobbyService.act(id, action, bearer(request.headers.authorization)));
  });

  app.post("/games", async (request, reply) => {
    const body = createGameRequestSchema.parse(request.body);
    const accountId = await creatorAccountId(request.headers.authorization);
    const game = "settings" in body
      ? await gameService.create(body.settings, body.mode, "withCredential" in body, accountId)
      : await gameService.create({ difficulty: body.difficulty }, body.mode, false, accountId);
    if ("playerCredential" in game) reply.header("Cache-Control", "no-store");
    return reply.code(HttpStatus.CREATED).send(game);
  });

  app.post("/games/:id/replay", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const { playerCredential } = replayGameRequestSchema.parse(request.body ?? {});
    const accountId = await creatorAccountId(request.headers.authorization);
    const replay = replayGameResponseSchema.parse(await gameService.replay(id, playerCredential, accountId));
    return reply.header("Cache-Control", "no-store").code(HttpStatus.CREATED).send(replay);
  });

  app.get("/games/:id", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const { history } = gameViewRequestSchema.parse(request.query);
    const view = await gameService.getById(id, bearer(request.headers.authorization), history === "1");
    if (view.mode === "duo") reply.header("Cache-Control", "no-store");
    return view;
  });

  app.post("/games/:id/join", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = joinGameRequestSchema.parse(request.body);
    reply.header("Cache-Control", "no-store");
    if (body.intent === "prepare") return gameService.prepareJoin(id, body.inviteToken);
    const accountId = body.accountToken ? (await accountService.getProfile(body.accountToken)).id : undefined;
    const result = await gameService.join(id, body.inviteToken, bearer(request.headers.authorization), body.intent === "confirm", accountId);
    const { created, ...response } = result;
    return reply.code(created ? HttpStatus.CREATED : HttpStatus.OK).send(response);
  });

  app.patch("/games/:id/cells", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const command = cellMoveCommandSchema.parse(request.body);
    return gameService.move(id, command, bearer(request.headers.authorization));
  });

  app.post("/games/:id/socket-ticket", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    duoCheckRequestSchema.parse(request.body ?? {});
    const ticket = await gameService.socketTicket(id, bearer(request.headers.authorization));
    return reply.code(HttpStatus.CREATED).send(ticket);
  });

  app.patch("/games/:id", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = z.union([saveGameBodySchema, checkGameBodySchema]).parse(request.body);
    return gameService.save(id, body.board, "revision" in body ? body.revision : undefined, bearer(request.headers.authorization));
  });

  app.post("/games/:id/check", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = z.union([checkGameBodySchema, duoCheckRequestSchema]).parse(request.body ?? {});
    return gameService.check(id, "board" in body ? body.board : undefined, bearer(request.headers.authorization));
  });
}
