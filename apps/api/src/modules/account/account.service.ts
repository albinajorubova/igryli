import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { Prisma } from "@prisma/client";
import type { AccountProfileUpdate } from "@sudoku/shared";
import { z } from "zod";
import { config } from "../../config";
import { HttpError } from "../../lib/http-error";
import { prisma } from "../../lib/prisma";
import { HttpStatus } from "../../lib/http-status";

const profile = { id: true, email: true, username: true, displayName: true } as const;
const minute = 60_000;
const resendReceiptSchema = z.object({ id: z.string().min(1) });
const resendErrorSchema = z.object({ message: z.string() });

function codeHash(secret: string, email: string, code: string): string {
  return createHmac("sha256", secret).update(`${email}:${code}`).digest("hex");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function loginUnavailable(): HttpError {
  return new HttpError(HttpStatus.SERVICE_UNAVAILABLE, "Email login is unavailable", "email_login_unavailable");
}

function unauthorized(): HttpError {
  return new HttpError(HttpStatus.UNAUTHORIZED, "Account session required", "account_session_required");
}

export const accountService = {
  async requestCode(email: string): Promise<void> {
    const { ACCOUNT_CODE_SECRET: secret, ACCOUNT_EMAIL_FROM: from, RESEND_API_KEY: apiKey, ACCOUNT_EMAIL_LOCAL_FILE: localFile } = config;
    if (!secret || (!localFile && (!from || !apiKey))) throw loginUnavailable();
    if (localFile && !email.endsWith(".test")) {
      throw new HttpError(HttpStatus.BAD_REQUEST, "Local login requires a .test email", "local_login_requires_test_email");
    }

    const code = randomInt(100_000_000).toString().padStart(8, "0");
    const now = new Date();
    const data = {
      codeHash: codeHash(secret, email, code),
      expiresAt: new Date(now.getTime() + 10 * minute),
      resendAfter: new Date(now.getTime() + minute),
      attempts: 5,
    };
    // shortcut: the cooldown is per recipient, add an IP limit at the gateway before public rollout.
    const inserted = await prisma.loginCode.createMany({ data: { email, ...data }, skipDuplicates: true });
    if (!inserted.count) {
      const updated = await prisma.loginCode.updateMany({ where: { email, resendAfter: { lte: now } }, data });
      if (!updated.count) throw new HttpError(HttpStatus.TOO_MANY_REQUESTS, "Wait before requesting another code", "login_code_cooldown");
    }

    if (localFile) {
      // shortcut: the file contains only the latest code, use a mail catcher for parallel manual testing.
      await writeFile(localFile, `Email: ${email}\nКод: ${code}\n`, { mode: 0o600 })
        .catch(() => { throw loginUnavailable(); });
      return;
    }

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "User-Agent": "sudoku-api" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "Код входа в Судоку",
        text: `Ваш код входа в Судоку: ${code}. Он действует 10 минут.`,
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
    if (response?.status === HttpStatus.FORBIDDEN) {
      const error = resendErrorSchema.safeParse(await response.json().catch(() => undefined));
      if (error.success && error.data.message.startsWith("You can only send testing emails to your own email address")) {
        throw new HttpError(HttpStatus.FORBIDDEN, "Test emails require the Resend account email", "email_login_test_recipient_required");
      }
    }
    if (!response?.ok) {
      await response?.body?.cancel().catch(() => undefined);
      throw loginUnavailable();
    }
    const receipt: unknown = await response.json().catch(() => undefined);
    if (!resendReceiptSchema.safeParse(receipt).success) throw loginUnavailable();
  },

  async verifyCode(email: string, code: string) {
    const secret = config.ACCOUNT_CODE_SECRET;
    if (!secret) throw loginUnavailable();

    const hash = Buffer.from(codeHash(secret, email, code), "hex");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * minute);
    const account = await prisma.$transaction(async (tx) => {
      const attempt = await tx.loginCode.updateMany({
        where: { email, expiresAt: { gt: new Date() }, attempts: { gt: 0 } },
        data: { attempts: { decrement: 1 } },
      });
      if (!attempt.count) return null;

      const challenge = await tx.loginCode.findUniqueOrThrow({ where: { email } });
      if (!timingSafeEqual(hash, Buffer.from(challenge.codeHash, "hex"))) return null;

      await tx.loginCode.update({ where: { email }, data: { attempts: 0 } });
      const account = await tx.account.upsert({ where: { email }, create: { email }, update: {}, select: profile });
      await tx.accountSession.create({ data: { tokenHash: tokenHash(token), accountId: account.id, expiresAt } });
      return account;
    });
    if (!account) throw new HttpError(HttpStatus.UNAUTHORIZED, "Invalid or expired login code", "invalid_login_code");
    return { account, token, expiresAt: expiresAt.toISOString() };
  },

  async getProfile(token?: string) {
    if (!token) throw unauthorized();
    const session = await prisma.accountSession.findUnique({
      where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() } },
      select: { account: { select: profile } },
    });
    if (!session) throw unauthorized();
    return session.account;
  },

  async listGames(accountId: string) {
    const games = await prisma.game.findMany({
      where: { OR: [{ players: { some: { accountId } } }, { room: { players: { some: { accountId } } } }] },
      select: { id: true, roomId: true, difficulty: true, isComplete: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      // shortcut: the page shows the latest 50 games, add pagination when older history needs navigation.
      take: 50,
    });
    return games.map((game) => ({ ...game, createdAt: game.createdAt.toISOString() }));
  },

  async updateProfile(token: string, data: AccountProfileUpdate) {
    const { id } = await accountService.getProfile(token);
    try {
      return await prisma.account.update({ where: { id }, data, select: profile });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new HttpError(HttpStatus.CONFLICT, "Username is already taken", "username_taken");
      }
      throw error;
    }
  },

  async logout(token: string): Promise<void> {
    await prisma.accountSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
  },
};
