import assert from "node:assert/strict";
import test from "node:test";
import { AxiosError, type AxiosResponse } from "axios";
import { cloneBoard, gameSettingsSchema } from "@sudoku/shared";
import { PUZZLE } from "../../../packages/shared/test/fixtures";
import { gameApi } from "@/entities/game/api/game";
import { useAccount } from "@/features/account/model/use-account";
import { writeAccountToken } from "@/shared/api/account-session";
import { currentApiOrigin, http } from "@/shared/api/http";

test("web account sends a code, restores the session, saves names and logs out", async (t) => {
  const adapter = http.defaults.adapter;
  t.after(() => { http.defaults.adapter = adapter; });
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const email = "player@example.com";
  const token = "x".repeat(43);
  const expiresAt = "2027-01-01T00:00:00.000Z";
  let profile = { id: "player", email, username: "", displayName: "" };
  let deliveryError: "email_login_unavailable" | "email_login_test_recipient_required" | null = "email_login_unavailable";
  let sent = 0;
  let expired = false;
  http.defaults.adapter = async (config) => {
    const response = (data?: unknown, status = 200): AxiosResponse => ({ config, data, status, statusText: "", headers: {} });
    const fail = (error: string, status: number) => { throw new AxiosError(error, undefined, config, undefined, response({ error }, status)); };
    if (config.url === "/api/account/login-code") {
      assert.deepEqual(JSON.parse(config.data), { email });
      assert.equal(config.headers.get("Authorization"), undefined);
      if (deliveryError) return fail(deliveryError, deliveryError === "email_login_unavailable" ? 503 : 403);
      sent++;
      return response(undefined, 204);
    }
    if (config.url === "/api/account/login") {
      const { code } = JSON.parse(config.data);
      assert.deepEqual(JSON.parse(config.data), { email, code });
      if (code !== "01234567") return fail("invalid_login_code", 401);
      return response({ account: { ...profile, username: null, displayName: null }, token, expiresAt });
    }
    assert.equal(config.headers.get("Authorization"), `Bearer ${token}`);
    if (config.url === "/api/account/logout") return response(undefined, 204);
    assert.equal(config.url, "/api/account");
    if (expired) return fail("account_session_required", 401);
    if (config.method === "patch") {
      const update = JSON.parse(config.data);
      if (update.username === "taken") return fail("username_taken", 409);
      profile = { ...profile, ...update };
    }
    return response(profile);
  };

  const first = useAccount(storage);
  first.email.value = "bad";
  await first.requestCode();
  assert.match(first.error.value, /действительный email/);
  first.email.value = "Player@Example.com";
  await first.requestCode();
  assert.match(first.error.value, /недоступна/);
  assert.equal(first.sentTo.value, "");
  deliveryError = "email_login_test_recipient_required";
  await first.requestCode();
  assert.match(first.error.value, /почту аккаунта Resend/);
  assert.equal(first.sentTo.value, "");
  deliveryError = null;
  await first.requestCode();
  assert.equal(first.sentTo.value, email);
  assert.equal(sent, 1);
  first.code.value = "00000000";
  await first.login();
  assert.match(first.error.value, /Код неверный/);
  first.code.value = "01234567";
  await first.login();
  assert.equal(first.account.value?.email, email);
  assert.equal(values.get(`sudoku:account:${currentApiOrigin}`), token);
  first.username.value = " Player_One ";
  first.displayName.value = " Игрок ";
  assert.equal(await first.save(), true);
  assert.equal(first.account.value?.username, "player_one");
  assert.equal(first.account.value?.displayName, "Игрок");
  first.username.value = "taken";
  assert.equal(await first.save(), undefined);
  assert.match(first.error.value, /уже занято/);
  assert.equal(first.account.value?.username, "player_one");

  const reloaded = useAccount(storage);
  await reloaded.restore();
  assert.deepEqual(reloaded.account.value, first.account.value);
  await reloaded.logout();
  assert.equal(reloaded.account.value, null);
  assert.equal(values.size, 0);

  values.set(`sudoku:account:${currentApiOrigin}`, token);
  expired = true;
  const stale = useAccount(storage);
  await stale.restore();
  assert.match(stale.error.value, /Сессия истекла/);
  assert.equal(values.size, 0);
});

test("web creation sends the account token for solo and rooms only while signed in", async (t) => {
  const adapter = http.defaults.adapter;
  t.after(() => { http.defaults.adapter = adapter; writeAccountToken(""); });
  const token = "x".repeat(43);
  const settings = gameSettingsSchema.parse({ difficulty: "easy" });
  const requests: unknown[] = [];
  http.defaults.adapter = async (config) => {
    const body = JSON.parse(config.data);
    requests.push([config.url, body.mode, config.headers.get("Authorization")]);
    const snapshot = {
      id: "game-1", mode: body.mode, difficulty: "easy", settings, puzzle: cloneBoard(PUZZLE), board: cloneBoard(PUZZLE),
      revision: 0, isComplete: false, createdAt: "2026-12-08T12:00:00Z", updatedAt: "2026-12-08T12:00:00Z",
    };
    const playerCredential = "a".repeat(43);
    const data = config.url === "/api/rooms" ? {
      lobby: { id: "room-1", mode: "lobby", gameId: null, selfSeat: 1, settings, settingsRevision: 0,
        readySeats: [], players: [{ seat: 1, joinedAt: snapshot.createdAt }] },
      playerCredential, inviteToken: "b".repeat(43),
    } : { snapshot, playerCredential };
    return { data, status: 201, statusText: "", config, headers: {} };
  };
  writeAccountToken(token);
  await gameApi.create(settings);
  await gameApi.createLobby();
  writeAccountToken("");
  await gameApi.create(settings);
  await gameApi.createLobby();
  assert.deepEqual(requests, [
    ["/api/games", "solo", `Bearer ${token}`],
    ["/api/rooms", undefined, `Bearer ${token}`],
    ["/api/games", "solo", undefined],
    ["/api/rooms", undefined, undefined],
  ]);
});
