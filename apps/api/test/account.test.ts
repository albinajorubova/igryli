import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { accountLoginResponseSchema, accountProfileSchema } from "@sudoku/shared";
import { HttpStatus } from "../src/lib/http-status";

const databaseUrl = process.env.SUDOKU_DB_TEST_URL ?? (process.env.SUDOKU_DB_USE_LOCAL === "1" ? process.env.DATABASE_URL : undefined);
process.env.DATABASE_URL = databaseUrl ?? process.env.DATABASE_URL ?? "postgresql://test:test@localhost:5432/sudoku_test";
process.env.ACCOUNT_CODE_SECRET = "test-only-secret-for-email-login-123456";
process.env.ACCOUNT_EMAIL_FROM = "sudoku@example.com";
process.env.RESEND_API_KEY = "test-only-key";

const { buildApp } = await import("../src/app");
const { config } = await import("../src/config");
const { prisma } = await import("../src/lib/prisma");

test("account routes reject invalid input and missing credentials", async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const request = await app.inject({ method: "POST", url: "/api/account/login-code", payload: { email: "invalid" } });
  assert.equal(request.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal(request.headers["cache-control"], "no-store");
  const login = await app.inject({ method: "POST", url: "/api/account/login", payload: { email: "test@example.com", code: 12345678 } });
  assert.equal(login.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal((await app.inject({ method: "GET", url: "/api/account" })).statusCode, HttpStatus.UNAUTHORIZED);
});

test("email login consumes a code once and returns the same account on another device", {
  skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration",
}, async (t) => {
  const app = await buildApp();
  const unique = randomUUID().replaceAll("-", "").slice(0, 12);
  const email = `account-${unique}@example.com`;
  const secondEmail = `second-${unique}@example.com`;
  const username = `player_${unique}`;
  const codes = new Map<string, string>();
  let deliveryStatus: number = HttpStatus.OK;
  let deliveryReceipt: object = { id: "test-resend-id" };
  const deliver = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.resend.com/emails");
    const body = JSON.parse(String(init.body));
    const code = body.text.match(/\b[0-9]{8}\b/)?.[0];
    assert.ok(code);
    if (deliveryStatus !== HttpStatus.OK || !("id" in deliveryReceipt)) return Response.json(deliveryReceipt, { status: deliveryStatus });
    codes.set(body.to[0], code);
    return Response.json(deliveryReceipt);
  });
  t.after(async () => {
    const where = { email: { in: [email, secondEmail] } };
    await prisma.loginCode.deleteMany({ where });
    await prisma.account.deleteMany({ where });
    await app.close();
    await prisma.$disconnect();
  });

  const post = (path: string, payload: object) => app.inject({ method: "POST", url: `/api/account/${path}`, payload });
  const login = (email: string, code = codes.get(email)) => post("login", { email, code });
  const getProfile = (token: string) => app.inject({ method: "GET", url: "/api/account", headers: { authorization: `Bearer ${token}` } });
  const updateProfile = (token: string, username: string) => app.inject({
    method: "PATCH", url: "/api/account", headers: { authorization: `Bearer ${token}` }, payload: { username, displayName: "  Игрок  " },
  });

  const sends = await Promise.all([post("login-code", { email }), post("login-code", { email: email.toUpperCase() })]);
  assert.deepEqual(sends.map((response) => response.statusCode).sort(), [HttpStatus.NO_CONTENT, HttpStatus.TOO_MANY_REQUESTS]);
  assert.equal(deliver.mock.callCount(), 1);
  assert.equal(sends.find((response) => response.statusCode === HttpStatus.NO_CONTENT)?.body, "");
  const wrongCode = codes.get(email) === "00000000" ? "00000001" : "00000000";
  assert.equal((await login(email, wrongCode)).statusCode, HttpStatus.UNAUTHORIZED);

  const logins = await Promise.all([login(email), login(email)]);
  assert.deepEqual(logins.map((response) => response.statusCode).sort(), [HttpStatus.OK, HttpStatus.UNAUTHORIZED]);
  const first = accountLoginResponseSchema.parse(logins.find((response) => response.statusCode === HttpStatus.OK)?.json());
  assert.equal(first.account.email, email);
  assert.equal(first.account.username, null);
  assert.equal((await updateProfile(first.token, "!")).statusCode, HttpStatus.BAD_REQUEST);
  const updated = accountProfileSchema.parse((await updateProfile(first.token, username.toUpperCase())).json());
  assert.equal(updated.username, username);
  assert.equal(updated.displayName, "Игрок");

  await prisma.loginCode.update({ where: { email }, data: { resendAfter: new Date(0) } });
  assert.equal((await post("login-code", { email })).statusCode, HttpStatus.NO_CONTENT);
  const otherDevice = accountLoginResponseSchema.parse((await login(email)).json());
  assert.deepEqual(otherDevice.account, updated);
  assert.notEqual(otherDevice.token, first.token);
  assert.equal((await app.inject({ method: "POST", url: "/api/account/logout", headers: { authorization: `Bearer ${first.token}` } })).statusCode, HttpStatus.NO_CONTENT);
  assert.equal((await getProfile(first.token)).statusCode, HttpStatus.UNAUTHORIZED);
  assert.deepEqual((await getProfile(otherDevice.token)).json(), updated);

  deliveryStatus = HttpStatus.INTERNAL_SERVER_ERROR;
  assert.equal((await post("login-code", { email: secondEmail })).statusCode, HttpStatus.SERVICE_UNAVAILABLE);
  assert.equal((await post("login-code", { email: secondEmail })).statusCode, HttpStatus.TOO_MANY_REQUESTS);
  await prisma.loginCode.update({ where: { email: secondEmail }, data: { resendAfter: new Date(0) } });
  deliveryStatus = HttpStatus.FORBIDDEN;
  deliveryReceipt = { message: "You can only send testing emails to your own email address (owner@example.com)." };
  const restricted = await post("login-code", { email: secondEmail });
  assert.equal(restricted.statusCode, HttpStatus.FORBIDDEN);
  assert.equal(restricted.json().error, "email_login_test_recipient_required");
  assert.doesNotMatch(restricted.body, /owner@example\.com/);
  await prisma.loginCode.update({ where: { email: secondEmail }, data: { resendAfter: new Date(0) } });
  deliveryStatus = HttpStatus.OK;
  deliveryReceipt = {};
  assert.equal((await post("login-code", { email: secondEmail })).json().error, "email_login_unavailable");
  await prisma.loginCode.update({ where: { email: secondEmail }, data: { resendAfter: new Date(0) } });
  deliveryReceipt = { id: "test-resend-id" };
  assert.equal((await post("login-code", { email: secondEmail })).statusCode, HttpStatus.NO_CONTENT);
  for (let attempt = 0; attempt < 5; attempt++) {
    const wrong = codes.get(secondEmail) === "00000000" ? "00000001" : "00000000";
    assert.equal((await login(secondEmail, wrong)).statusCode, HttpStatus.UNAUTHORIZED);
  }
  assert.equal((await login(secondEmail)).statusCode, HttpStatus.UNAUTHORIZED);
  await prisma.loginCode.update({ where: { email: secondEmail }, data: { attempts: 5, expiresAt: new Date(0) } });
  assert.equal((await login(secondEmail)).statusCode, HttpStatus.UNAUTHORIZED);
  await prisma.loginCode.update({ where: { email: secondEmail }, data: { resendAfter: new Date(0) } });
  assert.equal((await post("login-code", { email: secondEmail })).statusCode, HttpStatus.NO_CONTENT);
  const second = accountLoginResponseSchema.parse((await login(secondEmail)).json());
  assert.equal((await updateProfile(second.token, username)).statusCode, HttpStatus.CONFLICT);

  await prisma.accountSession.updateMany({ where: { accountId: second.account.id }, data: { expiresAt: new Date(0) } });
  assert.equal((await getProfile(second.token)).statusCode, HttpStatus.UNAUTHORIZED);
});

test("local email mode writes the code to a file only for a test address", {
  skip: !databaseUrl && "Set SUDOKU_DB_TEST_URL to run PostgreSQL integration",
}, async (t) => {
  const app = await buildApp();
  const folder = await mkdtemp(join(tmpdir(), "sudoku-mail-"));
  const file = join(folder, "account-mail.log");
  const previousFile = config.ACCOUNT_EMAIL_LOCAL_FILE;
  config.ACCOUNT_EMAIL_LOCAL_FILE = file;
  const email = `account-${randomUUID()}@example.test`;
  const deliver = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected email delivery"); });
  t.after(async () => {
    config.ACCOUNT_EMAIL_LOCAL_FILE = previousFile;
    await app.close();
    await rm(folder, { recursive: true, force: true });
    await prisma.loginCode.deleteMany({ where: { email } });
    await prisma.account.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  const request = (email: string) => app.inject({ method: "POST", url: "/api/account/login-code", payload: { email } });
  const rejected = await request("player@example.com");
  assert.equal(rejected.statusCode, HttpStatus.BAD_REQUEST);
  assert.equal(rejected.json().error, "local_login_requires_test_email");
  await assert.rejects(readFile(file), { code: "ENOENT" });

  const local = await request(email);
  assert.equal(local.statusCode, HttpStatus.NO_CONTENT);
  assert.equal(local.body, "");
  const contents = await readFile(file, "utf8");
  assert.ok(contents.includes(email));
  const code = contents.match(/Код: ([0-9]{8})/)?.[1];
  assert.ok(code);
  const login = await app.inject({ method: "POST", url: "/api/account/login", payload: { email, code } });
  assert.equal(login.statusCode, HttpStatus.OK);
  assert.equal(accountLoginResponseSchema.parse(login.json()).account.email, email);
  assert.equal(deliver.mock.callCount(), 0);
});
