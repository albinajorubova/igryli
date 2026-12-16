import assert from "node:assert/strict";
import test from "node:test";
import { gameService } from "../src/modules/game/game.service";
import { duoCreateResponseSchema } from "@sudoku/shared";
import { HttpStatus } from "../src/lib/http-status";

process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");

test("the creation route passes duo mode and returns private create response", async (t) => {
  let mode: unknown;
  t.mock.method(gameService, "create", async (_difficulty, selectedMode) => {
    mode = selectedMode;
    return {
      snapshot: {
        id: "room-1", puzzle: Array.from({ length: 9 }, () => Array(9).fill(0)),
        board: Array.from({ length: 9 }, () => Array(9).fill(0)), difficulty: "easy",
        isComplete: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        mode: "duo", revision: 0, selfSeat: 1, players: [{ seat: 1, joinedAt: new Date().toISOString() }],
        settings: { difficulty: "easy", playMode: "relaxed", feedbackMode: "off", hints: false }, remainingLives: 3,
      },
      playerCredential: "a".repeat(43), inviteToken: "b".repeat(43),
    };
  });
  const app = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy", mode: "duo" } });
  assert.equal(response.statusCode, HttpStatus.CREATED);
  assert.equal(mode, "duo");
  assert.equal(duoCreateResponseSchema.safeParse(response.json()).success, true);
});
