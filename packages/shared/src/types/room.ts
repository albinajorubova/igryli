import { z } from "zod";
import { cellValueSchema, positionSchema } from "./board";
import { difficultySchema, gameDtoSchema, gameRevisionSchema } from "./game";
import { sessionModeSchema } from "./session";
import { gameSettingsSchema, MAX_LIVES } from "./game-settings";

export const playerSeatSchema = z.union([z.literal(1), z.literal(2)]);
export type PlayerSeat = z.infer<typeof playerSeatSchema>;

export const roomPlayerSchema = z.object({
  seat: playerSeatSchema,
  joinedAt: z.string().datetime(),
}).strict();
export type RoomPlayer = z.infer<typeof roomPlayerSchema>;

export const roomLobbySchema = z.object({
  mode: z.literal("lobby"),
  id: z.string().min(1),
  gameId: z.string().min(1).nullable(),
  selfSeat: playerSeatSchema,
  players: z.array(roomPlayerSchema),
  settings: gameSettingsSchema,
  settingsRevision: gameRevisionSchema,
  readySeats: z.array(playerSeatSchema),
}).strict();
export type RoomLobby = z.infer<typeof roomLobbySchema>;

export const roomLobbyActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("settings"), revision: gameRevisionSchema, settings: gameSettingsSchema }).strict(),
  z.object({ type: z.literal("ready"), revision: gameRevisionSchema, ready: z.boolean() }).strict(),
  z.object({ type: z.literal("start"), revision: gameRevisionSchema }).strict(),
]);
export type RoomLobbyAction = z.infer<typeof roomLobbyActionSchema>;

// Credentials and invites are opaque 32-byte base64url tokens. Entropy is supplied by the API.
export const privateTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const roomLobbyCreateResponseSchema = z.object({
  lobby: roomLobbySchema,
  playerCredential: privateTokenSchema,
  inviteToken: privateTokenSchema,
}).strict();

export const soloSnapshotSchema = gameDtoSchema.extend({
  mode: z.literal("solo"),
  settings: gameSettingsSchema.optional(),
}).strict();
export type SoloSnapshot = z.infer<typeof soloSnapshotSchema>;

export const ROOM_MOVE_LIMIT = 100;
export const roomMoveSchema = z.object({
  gameId: z.string().min(1),
  revision: gameRevisionSchema.positive(),
  actorSeat: playerSeatSchema,
  row: positionSchema.shape.row,
  col: positionSchema.shape.col,
  value: cellValueSchema,
}).strict();
export type RoomMove = z.infer<typeof roomMoveSchema>;

export const roomSnapshotSchema = gameDtoSchema.extend({
  mode: z.literal("duo"),
  roomId: z.string().min(1).optional(),
  settings: gameSettingsSchema,
  remainingLives: z.number().int().min(0).max(MAX_LIVES),
  selfSeat: playerSeatSchema,
  moves: z.array(roomMoveSchema).max(ROOM_MOVE_LIMIT).optional(),
  players: z.array(roomPlayerSchema).min(1).max(2).refine((players) =>
    players.some((player) => player.seat === 1) && new Set(players.map((player) => player.seat)).size === players.length,
  ),
}).strict().refine((snapshot) => snapshot.players.some((player) => player.seat === snapshot.selfSeat));
export type RoomSnapshot = z.infer<typeof roomSnapshotSchema>;

export const gameSnapshotSchema = z.union([soloSnapshotSchema, roomSnapshotSchema]);
export type GameSnapshot = z.infer<typeof gameSnapshotSchema>;
export const gameViewResponseSchema = z.union([gameSnapshotSchema, roomLobbySchema]);
export type GameView = z.infer<typeof gameViewResponseSchema>;

/** Target POST /api/games body; omission of mode preserves existing solo callers. */
const legacyCreateGameRequestSchema = z.object({
  difficulty: difficultySchema,
  mode: sessionModeSchema.default("solo"),
}).strict();
export const createGameRequestSchema = z.union([
  z.object({ mode: z.literal("solo"), settings: gameSettingsSchema, withCredential: z.literal(true) }).strict(),
  z.object({ mode: sessionModeSchema, settings: gameSettingsSchema }).strict(),
  legacyCreateGameRequestSchema,
]);
export type CreateGameRequest = z.input<typeof createGameRequestSchema>;

export const duoCreateResponseSchema = z.object({
  snapshot: roomSnapshotSchema,
  playerCredential: privateTokenSchema,
  inviteToken: privateTokenSchema,
}).strict();
export type DuoCreateResponse = z.infer<typeof duoCreateResponseSchema>;
export const soloCreateResponseSchema = z.object({
  snapshot: soloSnapshotSchema,
  playerCredential: privateTokenSchema,
}).strict();
export type SoloCreateResponse = z.infer<typeof soloCreateResponseSchema>;
export const replayGameRequestSchema = z.object({ playerCredential: privateTokenSchema.optional() }).strict();
export const replayGameResponseSchema = z.union([soloCreateResponseSchema, z.object({ snapshot: roomSnapshotSchema }).strict()]);
export const gameViewRequestSchema = z.object({ history: z.literal("1").optional() }).strict();
export const createGameResponseSchema = z.union([soloSnapshotSchema, soloCreateResponseSchema, duoCreateResponseSchema]);
export type CreateGameResponse = z.infer<typeof createGameResponseSchema>;

export const joinGameRequestSchema = z.object({
  inviteToken: privateTokenSchema,
  intent: z.enum(["prepare", "confirm"]).optional(),
  accountToken: privateTokenSchema.optional(),
}).strict();
export const joinCredentialResponseSchema = duoCreateResponseSchema.pick({ playerCredential: true });
export const joinGameResponseSchema = z.union([
  z.object({ snapshot: roomSnapshotSchema, playerCredential: privateTokenSchema }).strict(),
  z.object({ snapshot: roomSnapshotSchema }).strict(),
  z.object({ lobby: roomLobbySchema, playerCredential: privateTokenSchema.optional() }).strict(),
]);
export type JoinGameResponse = z.infer<typeof joinGameResponseSchema>;

export const cellMoveCommandSchema = z.object({
  row: positionSchema.shape.row,
  col: positionSchema.shape.col,
  value: cellValueSchema,
  expectedValue: cellValueSchema,
  mutationId: z.string().uuid(),
}).strict();
export type CellMoveCommand = z.infer<typeof cellMoveCommandSchema>;

export const cellMoveAckSchema = z.object({
  mutationId: cellMoveCommandSchema.shape.mutationId,
  revision: gameRevisionSchema.positive(),
  actorSeat: playerSeatSchema,
  row: positionSchema.shape.row,
  col: positionSchema.shape.col,
  value: cellValueSchema,
  isComplete: z.boolean(),
  completedAt: z.string().datetime().optional(),
  remainingLives: z.number().int().min(0).max(MAX_LIVES).optional(),
}).strict();
export type CellMoveAck = z.infer<typeof cellMoveAckSchema>;

export const errorCodeSchema = z.enum([
  "validation_error",
  "game_not_found",
  "invalid_invite",
  "room_full",
  "unauthorized_player",
  "immutable_given",
  "unchanged_cell",
  "stale_cell",
  "stale_board",
  "game_complete",
  "mutation_id_reused",
  "full_board_write_forbidden",
  "invalid_ticket",
  "transport_unavailable",
  "account_session_required",
  "email_login_unavailable",
  "email_login_test_recipient_required",
  "invalid_login_code",
  "local_login_requires_test_email",
  "login_code_cooldown",
  "username_taken",
  "game_link_forbidden",
  "game_already_linked",
  "game_not_complete",
  "stale_room_settings",
  "room_not_ready",
  "room_already_started",
  "room_host_required",
  "internal_error",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const apiErrorSchema = z.object({
  error: errorCodeSchema,
  message: z.string(),
}).strict();
export type ApiError = z.infer<typeof apiErrorSchema>;

export const validationErrorSchema = apiErrorSchema.extend({
  error: z.literal("validation_error"),
  details: z.array(z.object({
    path: z.array(z.union([z.string(), z.number().int()])),
    message: z.string(),
  }).strict()),
}).strict();
export type ValidationError = z.infer<typeof validationErrorSchema>;

export const staleCellResponseSchema = apiErrorSchema.extend({
  error: z.literal("stale_cell"),
  snapshot: roomSnapshotSchema,
}).strict();
export type StaleCellResponse = z.infer<typeof staleCellResponseSchema>;

export const duoCheckRequestSchema = z.object({}).strict();

export const socketTicketResponseSchema = z.object({
  ticket: privateTokenSchema,
  expiresAt: z.string().datetime(),
}).strict();
export type SocketTicketResponse = z.infer<typeof socketTicketResponseSchema>;

export const cellChangedEventSchema = cellMoveAckSchema.extend({ type: z.literal("cell.changed") }).strict();

export const socketEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("room.heartbeat") }).strict(),
  z.object({
    type: z.literal("room.snapshot"),
    snapshot: roomSnapshotSchema,
    connectedSeats: z.array(playerSeatSchema).max(2),
  }).strict(),
  cellChangedEventSchema,
  z.object({
    type: z.literal("game.completed"),
    revision: gameRevisionSchema.positive(),
    actorSeat: playerSeatSchema,
    completedAt: z.string().datetime(),
  }).strict(),
  z.object({
    type: z.literal("player.presence"),
    seat: playerSeatSchema,
    connected: z.boolean(),
  }).strict(),
]);
export type SocketEvent = z.infer<typeof socketEventSchema>;
