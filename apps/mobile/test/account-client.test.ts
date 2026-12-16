import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccountClient } from "../src/entities/account/api/account-client";
import { ApiRequestError, InvalidApiResponseError } from "../src/shared/api/http";

test("mobile account uses the shared API, including empty responses and bearer credentials", async () => {
  const token = "x".repeat(43);
  const email = "player@example.test";
  const changes = { username: "player", displayName: "Игрок" };
  const profile = { id: "player-1", email, ...changes };
  const responses = [
    Response.json({ error: "email_login_test_recipient_required", message: "Test recipient required" }, { status: 403 }),
    new Response(null, { status: 204 }),
    Response.json({ account: { ...profile, username: null, displayName: null }, token, expiresAt: "2027-01-01T00:00:00Z" }),
    Response.json(profile),
    Response.json(profile),
    Response.json({ error: "username_taken", message: "Username is already taken" }, { status: 409 }),
    new Response(null, { status: 204 }),
    new Response(null, { status: 204 }),
  ];
  const requests: unknown[] = [];
  const client = createAccountClient("https://sudoku.example.test", async (input, init) => {
    requests.push([
      init?.method,
      new URL(String(input)).pathname,
      new Headers(init?.headers).get("Authorization"),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    const response = responses.shift();
    assert.ok(response);
    return response;
  });

  await assert.rejects(client.requestCode(email), (error) =>
    error instanceof ApiRequestError && error.status === 403 && error.code === "email_login_test_recipient_required");
  await client.requestCode(email);
  assert.equal((await client.login(email, "01234567")).token, token);
  assert.deepEqual(await client.profile(token), profile);
  assert.deepEqual(await client.save(token, changes), profile);
  await assert.rejects(client.save(token, changes), (error) =>
    error instanceof ApiRequestError && error.status === 409 && error.code === "username_taken");
  await client.logout(token);
  await assert.rejects(client.profile(token), InvalidApiResponseError);

  const auth = `Bearer ${token}`;
  assert.deepEqual(requests, [
    ["POST", "/api/account/login-code", null, { email }],
    ["POST", "/api/account/login-code", null, { email }],
    ["POST", "/api/account/login", null, { email, code: "01234567" }],
    ["GET", "/api/account", auth, null],
    ["PATCH", "/api/account", auth, changes],
    ["PATCH", "/api/account", auth, changes],
    ["POST", "/api/account/logout", auth, null],
    ["GET", "/api/account", auth, null],
  ]);
});
