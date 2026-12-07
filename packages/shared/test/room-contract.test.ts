import assert from "node:assert/strict";
import test from "node:test";
import {
  apiErrorSchema,
  cellMoveAckSchema,
  cellMoveCommandSchema,
  checkGameResultSchema,
  createGameRequestSchema,
  createGameResponseSchema,
  duoCheckRequestSchema,
  gameDtoSchema,
  gameSnapshotSchema,
  joinCredentialResponseSchema,
  joinGameRequestSchema,
  joinGameResponseSchema,
  roomSnapshotSchema,
  socketEventSchema,
  socketTicketResponseSchema,
  staleCellResponseSchema,
  validationErrorSchema,
} from "../src/index";
import { PUZZLE } from "./fixtures";

const credential = "A".repeat(43);
const inviteToken = "B".repeat(43);
const mutationId = "4fb8bf78-cdc1-40c6-a887-9686eb3203bb";
const joinedAt = "2026-11-18T12:00:00.000Z";

const game = {
  id: "game-1",
  puzzle: PUZZLE,
  board: PUZZLE,
  difficulty: "easy",
  revision: 0,
  isComplete: false,
  createdAt: joinedAt,
  updatedAt: joinedAt,
} as const;

const solo = { ...game, mode: "solo", revision: 0 } as const;
const room = {
  ...game,
  mode: "duo",
  settings: { difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false },
  remainingLives: 3,
  revision: 0,
  selfSeat: 1,
  players: [{ seat: 1, joinedAt }],
} as const;

test("creation contracts default to solo and accept duo mode", () => {
  assert.equal(createGameRequestSchema.parse({ difficulty: "easy" }).mode, "solo");
  assert.equal(createGameRequestSchema.parse({ difficulty: "medium", mode: "duo" }).mode, "duo");
  assert.equal(createGameRequestSchema.safeParse({ difficulty: "easy", mode: "solo" }).success, true);
  assert.equal(createGameRequestSchema.safeParse({ difficulty: "easy", mode: "duo" }).success, true);
  assert.equal(createGameRequestSchema.safeParse({ mode: "duo", settings: { difficulty: "easy", playMode: "timed" } }).success, true);
  assert.equal(createGameResponseSchema.safeParse(solo).success, true);
  assert.equal(createGameResponseSchema.safeParse({ snapshot: room, playerCredential: credential, inviteToken }).success, true);
  assert.equal(createGameResponseSchema.safeParse({ snapshot: room, playerCredential: credential }).success, false);
});

test("joining and room snapshots express one or two distinct seats without exposing secrets", () => {
  assert.equal(joinGameRequestSchema.safeParse({ inviteToken }).success, true);
  assert.equal(joinGameRequestSchema.safeParse({ inviteToken: "short" }).success, false);
  assert.equal(joinGameRequestSchema.safeParse({ inviteToken, intent: "prepare" }).success, true);
  assert.equal(joinGameRequestSchema.safeParse({ inviteToken, intent: "confirm" }).success, true);
  assert.equal(joinCredentialResponseSchema.safeParse({ playerCredential: credential }).success, true);
  assert.equal(joinCredentialResponseSchema.safeParse({ playerCredential: credential, snapshot: room }).success, false);
  assert.equal(joinGameResponseSchema.safeParse({ snapshot: room, playerCredential: credential }).success, true);
  assert.equal(joinGameResponseSchema.safeParse({ snapshot: room }).success, true);
  assert.equal(roomSnapshotSchema.safeParse({ ...room, players: [...room.players, { seat: 1, joinedAt }] }).success, false);
  assert.equal(roomSnapshotSchema.safeParse({ ...room, selfSeat: 2 }).success, false);
  assert.equal(roomSnapshotSchema.safeParse({ ...room, inviteToken }).success, false);
  assert.equal(gameSnapshotSchema.safeParse({ ...room, solution: PUZZLE }).success, false);
});

test("a move, acknowledgement and stale-cell response preserve coordinates and revisions", () => {
  const move = { row: 0, col: 0, value: 5, expectedValue: 0, mutationId };
  assert.equal(cellMoveCommandSchema.safeParse(move).success, true);
  assert.equal(cellMoveCommandSchema.safeParse({ ...move, row: 9 }).success, false);
  assert.equal(cellMoveCommandSchema.safeParse({ ...move, value: 10 }).success, false);
  assert.equal(cellMoveCommandSchema.safeParse({ ...move, mutationId: "retry" }).success, false);
  assert.equal(cellMoveAckSchema.safeParse({ ...move, revision: 1, actorSeat: 2, isComplete: false }).success, false);
  assert.equal(cellMoveAckSchema.safeParse({ mutationId, revision: 1, actorSeat: 2, row: 0, col: 0, value: 5, isComplete: false }).success, true);
  assert.equal(staleCellResponseSchema.safeParse({ error: "stale_cell", message: "Cell changed", snapshot: { ...room, revision: 1 } }).success, true);
  assert.equal(staleCellResponseSchema.safeParse({ error: "stale_cell", message: "Cell changed" }).success, false);
});

test("completion and resynchronization events carry only public room state", () => {
  const snapshot = { type: "room.snapshot", snapshot: room, connectedSeats: [1] };
  const changed = { type: "cell.changed", mutationId, revision: 1, actorSeat: 2, row: 0, col: 0, value: 5, isComplete: true };
  const completed = { type: "game.completed", revision: 1, actorSeat: 2, completedAt: joinedAt };
  const presence = { type: "player.presence", seat: 2, connected: true };
  const heartbeat = { type: "room.heartbeat" };
  for (const event of [snapshot, changed, completed, presence, heartbeat]) {
    assert.equal(socketEventSchema.safeParse(event).success, true);
    assert.equal(socketEventSchema.safeParse({ ...event, solution: PUZZLE }).success, false);
  }
  assert.equal(socketEventSchema.safeParse({ ...snapshot, snapshot: { ...room, playerCredential: credential } }).success, false);
  assert.equal(socketTicketResponseSchema.safeParse({ ticket: credential, expiresAt: joinedAt }).success, true);
  assert.equal(duoCheckRequestSchema.safeParse({}).success, true);
  assert.equal(duoCheckRequestSchema.safeParse({ board: PUZZLE }).success, false);
});

test("every public response shape rejects a solution field", () => {
  const check = { isComplete: false, isCorrect: false, hasConflicts: false, correctCells: [], incorrectCells: [] };
  const payloads = [
    [gameDtoSchema, game],
    [gameSnapshotSchema, solo],
    [createGameResponseSchema, { snapshot: room, playerCredential: credential, inviteToken }],
    [joinGameResponseSchema, { snapshot: room, playerCredential: credential }],
    [checkGameResultSchema, check],
    [cellMoveAckSchema, { mutationId, revision: 1, actorSeat: 1, row: 0, col: 0, value: 5, isComplete: false }],
    [staleCellResponseSchema, { error: "stale_cell", message: "Cell changed", snapshot: room }],
    [socketTicketResponseSchema, { ticket: credential, expiresAt: joinedAt }],
    [apiErrorSchema, { error: "game_not_found", message: "Game not found" }],
    [validationErrorSchema, { error: "validation_error", message: "Invalid request", details: [] }],
  ] as const;
  for (const [schema, payload] of payloads) {
    assert.equal(schema.safeParse(payload).success, true);
    assert.equal(schema.safeParse({ ...payload, solution: PUZZLE }).success, false);
  }
  assert.equal(validationErrorSchema.safeParse({ error: "validation_error", message: "Invalid request", details: [{ path: ["inviteToken"], message: "Invalid", input: inviteToken }] }).success, false);
});
