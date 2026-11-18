import assert from "node:assert/strict";
import test from "node:test";
import { gameService } from "../src/modules/game/game.service";

process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/sudoku_test";
const { buildApp } = await import("../src/app");

test("the current creation route rejects duo rather than silently creating a solo board", async (t) => {
  let creations = 0;
  t.mock.method(gameService, "create", async () => {
    creations += 1;
    throw new Error("must not create a game");
  });
  const app = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({ method: "POST", url: "/api/games", payload: { difficulty: "easy", mode: "duo" } });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error, "validation_error");
  assert.equal(creations, 0);
});
