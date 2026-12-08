import assert from "node:assert/strict";
import test from "node:test";
import { checkApiHealth, http } from "@/shared/api/http";
import { apiStorageKey, parseServerAddress, readApiSettings, writeServerAddress } from "@/shared/api/server-settings";

test("saved server address survives reload and keeps old room credentials separate", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  const key = "sudoku-room-player:room-1";
  const original = readApiSettings("http://localhost:3001", storage);
  assert.equal(apiStorageKey(original, key), key);
  writeServerAddress(storage, original, " https://game.example/ ");
  const reloaded = readApiSettings("http://localhost:3001", storage);
  assert.equal(reloaded.baseURL, "https://game.example");
  assert.notEqual(apiStorageKey(reloaded, key), key);
  writeServerAddress(storage, reloaded, null);
  assert.equal(apiStorageKey(readApiSettings("http://localhost:3001", storage), key), key);
  assert.notEqual(apiStorageKey(readApiSettings("https://new-default.example", storage), key), key);
});

test("server settings reject invitations, cleartext addresses, and credentials in the URL", () => {
  for (const address of ["https://a.example/game/1#invite=abc", "http://a.example", "https://user:pass@a.example"]) {
    assert.equal(parseServerAddress(address), null);
  }
});

test("checking another API calls its health endpoint without changing the current client", async (t) => {
  const baseURL = http.defaults.baseURL;
  const adapter = http.defaults.adapter;
  t.after(() => { http.defaults.adapter = adapter; });
  http.defaults.adapter = async (config) => {
    assert.equal(config.url, "https://game.example/health");
    assert.equal(config.headers.get("Authorization"), undefined);
    return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config };
  };
  await checkApiHealth("https://game.example");
  assert.equal(http.defaults.baseURL, baseURL);
});
