import assert from "node:assert/strict";
import { test } from "node:test";
import { createGameClient } from "../src/entities/game/api/game-client";
import { InvalidApiResponseError } from "../src/shared/api/http";
import { gameStorageKey, parseServerAddress } from "../src/shared/config/server-address";

test("the server field accepts HTTPS origins and rejects links to specific pages", () => {
  assert.equal(parseServerAddress(" https://ROOM.trycloudflare.com/ "), "https://room.trycloudflare.com");
  for (const address of ["http://room.example", "room.example", "https://room.example/game/123",
    "https://user:pw@room.example", "https://room.example/#invite=abc", "https://room.example/?q=1"]) {
    assert.equal(parseServerAddress(address), null, address);
  }
});

test("room credentials retain their old keys on the original server and stay isolated elsewhere", () => {
  const key = "sudoku-player-same-game-id";
  const original = "https://old.example";
  const newKey = gameStorageKey(key, "https://new.example", original);
  assert.equal(gameStorageKey(key, original, original), key);
  assert.notEqual(newKey, key);
  assert.notEqual(newKey, gameStorageKey(key, "https://new.example:444", original));
  assert.match(newKey, /^[A-Za-z0-9._-]+$/);
});

test("server validation checks only the selected host without sending room credentials", async () => {
  const client = createGameClient("https://new.example", async (input, init) => {
    assert.equal(String(input), "https://new.example/health");
    assert.equal(new Headers(init?.headers).get("Authorization"), null);
    return Response.json({ ok: true });
  });
  assert.equal(await client.checkHealth(), true);
  const wrongServer = createGameClient("https://wrong.example", async () => Response.json({ ok: false }));
  await assert.rejects(wrongServer.checkHealth(), InvalidApiResponseError);
});
