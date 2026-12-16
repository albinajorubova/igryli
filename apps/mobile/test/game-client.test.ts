import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneBoard, gameSettingsSchema, type Board, type SoloSnapshot } from "@sudoku/shared";
import { createGameClient } from "../src/entities/game/api/game-client";
import { saveSoloBoard } from "../src/features/play-solo/model/solo-board";
import { ApiRequestError, InvalidApiResponseError } from "../src/shared/api/http";

const board: Board = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => 0));
const snapshot: SoloSnapshot = {
  id: "game-1", puzzle: board, board, difficulty: "easy", mode: "solo", revision: 0,
  isComplete: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
};

test("mobile client sends settings and validates a solo snapshot", async () => {
  const playerCredential = "a".repeat(43);
  let sent: { url: string; method: string; body: unknown } | null = null;
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent = { url: String(input), method: init?.method ?? "", body: JSON.parse(String(init?.body)) as unknown };
    return Response.json({ snapshot, playerCredential }, { status: 201 });
  }) as typeof fetch;
  const client = createGameClient("http://10.0.2.2:3001", fetcher);
  const settings = gameSettingsSchema.parse({ difficulty: "easy" });
  const result = await client.createSolo(settings);
  assert.equal(result.snapshot.id, "game-1");
  assert.equal(result.playerCredential, playerCredential);
  assert.deepEqual(sent, {
    url: "http://10.0.2.2:3001/api/games", method: "POST",
    body: { mode: "solo", settings, withCredential: true },
  });
});

test("mobile creation supplies account authorization for solo and rooms", async () => {
  const token = "x".repeat(43);
  const playerCredential = "y".repeat(43);
  const settings = gameSettingsSchema.parse({ difficulty: "easy" });
  const sent: string[] = [];
  const client = createGameClient("https://api.example.test", async (_input, init) => {
    sent.push(new Headers(init?.headers).get("Authorization") ?? "");
    if (JSON.parse(String(init?.body)).mode === "solo") return Response.json({ snapshot, playerCredential });
    const room = { ...snapshot, mode: "duo", settings, selfSeat: 1, remainingLives: 3, players: [{ seat: 1, joinedAt: snapshot.createdAt }] };
    return Response.json({ snapshot: room, playerCredential, inviteToken: "z".repeat(43) });
  });
  await client.createSolo(settings, token);
  await client.createRoom(settings, token);
  await client.createRoom(settings);
  assert.deepEqual(sent, [`Bearer ${token}`, `Bearer ${token}`, ""]);
});

test("mobile client rejects a public snapshot containing the solution", async () => {
  const fetcher = (async () => Response.json({ ...snapshot, solution: board })) as typeof fetch;
  await assert.rejects(createGameClient("https://api.example.test", fetcher).get("game-1"), InvalidApiResponseError);
});

test("mobile repeat sends the room key separately from the account token", async () => {
  const accountToken = "x".repeat(43);
  const roomKey = "y".repeat(43);
  const client = createGameClient("https://api.example.test", async (input, init) => {
    assert.equal(String(input), "https://api.example.test/api/games/original/replay");
    assert.deepEqual(JSON.parse(String(init?.body)), { playerCredential: roomKey });
    assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${accountToken}`);
    return Response.json({ snapshot: { ...snapshot, id: "new-game", roomId: "original", mode: "duo",
      settings: gameSettingsSchema.parse({ difficulty: "easy" }), selfSeat: 1, remainingLives: 3,
      players: [{ seat: 1, joinedAt: snapshot.createdAt }],
    } }, { status: 201 });
  });
  assert.equal((await client.replay("original", roomKey, accountToken)).snapshot.id, "new-game");
});

test("mobile opens a lobby without a board and acts on the displayed settings revision", async () => {
  const token = "x".repeat(43);
  const lobby = {
    mode: "lobby", id: "room-1", gameId: null, selfSeat: 1, settingsRevision: 3, readySeats: [],
    players: [{ seat: 1, joinedAt: snapshot.createdAt }], settings: gameSettingsSchema.parse({ difficulty: "easy" }),
  };
  const requests: string[] = [];
  const client = createGameClient("https://api.example.test", async (input, init) => {
    const path = new URL(String(input)).pathname;
    requests.push(path);
    assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${token}`);
    if (path === "/api/rooms") return Response.json({ lobby, playerCredential: token, inviteToken: "y".repeat(43) });
    if (path.endsWith("/actions")) {
      assert.deepEqual(JSON.parse(String(init?.body)), { type: "ready", revision: 3, ready: true });
      return Response.json({ ...lobby, readySeats: [1] });
    }
    return Response.json(lobby);
  });
  assert.equal((await client.createLobby(token)).lobby.gameId, null);
  assert.equal((await client.get(lobby.id, token)).mode, "lobby");
  assert.deepEqual((await client.lobbyAction(lobby.id, token, { type: "ready", revision: 3, ready: true })).readySeats, [1]);
  assert.deepEqual(requests, ["/api/rooms", "/api/games/room-1", "/api/rooms/room-1/actions"]);
});

test("mobile client sends room credentials only in the authorization header", async () => {
  let url = "";
  let authorization = "";
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    url = String(input);
    authorization = String((init?.headers as Record<string, string>)?.Authorization);
    return Response.json({ error: "unauthorized_player", message: "Invalid player credential" }, { status: 401 });
  }) as typeof fetch;
  const client = createGameClient("https://api.example.test", fetcher);
  await assert.rejects(client.get("game-1", "secret"), (error: unknown) =>
    error instanceof ApiRequestError && error.status === 401 && error.code === "unauthorized_player",
  );
  assert.equal(url, "https://api.example.test/api/games/game-1");
  assert.equal(authorization, "Bearer secret");
  assert.equal(client.socketUrl("game-1"), "wss://api.example.test/api/games/game-1/live");
});

test("mobile client prepares a room credential before confirming with it", async () => {
  const inviteToken = "a".repeat(43);
  const credential = "b".repeat(43);
  const room = {
    ...snapshot, mode: "duo", selfSeat: 2, remainingLives: 3, settings: gameSettingsSchema.parse({ difficulty: "easy" }),
    players: [1, 2].map((seat) => ({ seat, joinedAt: snapshot.createdAt })),
  };
  const requests: { body: unknown; authorization: string | null }[] = [];
  const fetcher: typeof fetch = async (_input, init) => {
    requests.push({ body: JSON.parse(String(init?.body)), authorization: new Headers(init?.headers).get("Authorization") });
    return Response.json(requests.length === 1 ? { playerCredential: credential } : { snapshot: room });
  };
  const client = createGameClient("https://api.example.test", fetcher);
  assert.equal((await client.prepareJoin(room.id, inviteToken)).playerCredential, credential);
  const joined = await client.join(room.id, inviteToken, credential);
  assert.ok("snapshot" in joined);
  assert.equal(joined.snapshot.selfSeat, 2);
  assert.deepEqual(requests, [
    { body: { inviteToken, intent: "prepare" }, authorization: null },
    { body: { inviteToken, intent: "confirm" }, authorization: `Bearer ${credential}` },
  ]);
});

test("mobile client saves and checks a solo board using the existing API routes", async () => {
  const requests: { method: string; url: string; body: unknown }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ method: init?.method ?? "", url: String(input), body: JSON.parse(String(init?.body)) as unknown });
    if (init?.method === "PATCH") return Response.json(snapshot);
    return Response.json({ isComplete: false, isCorrect: false, hasConflicts: false, correctCells: [], incorrectCells: [] });
  }) as typeof fetch;
  const client = createGameClient("http://10.0.2.2:3001", fetcher);
  await client.saveSolo("game-1", board, 4);
  await client.checkSolo("game-1", board);
  assert.deepEqual(requests, [
    { method: "PATCH", url: "http://10.0.2.2:3001/api/games/game-1", body: { board, revision: 4 } },
    { method: "POST", url: "http://10.0.2.2:3001/api/games/game-1/check", body: { board } },
  ]);
});

test("a failed lives check sends no board save", async () => {
  const draft = cloneBoard(board);
  draft[0][0] = 9;
  const requests: string[] = [];
  const client = createGameClient("https://api.example.test", async (input, init) => {
    requests.push(`${init?.method} ${new URL(String(input)).pathname}`);
    throw new Error("Connection interrupted");
  });

  assert.deepEqual(await saveSoloBoard(client, snapshot, draft, true, () => true), { kind: "check_failed" });
  assert.deepEqual(requests, ["POST /api/games/game-1/check"]);
});

test("a checked wrong digit is saved against the current revision and retains its feedback", async () => {
  const draft = cloneBoard(board);
  draft[0][0] = 9;
  const feedback = { isComplete: false, isCorrect: false, hasConflicts: false, correctCells: [],
    incorrectCells: [{ row: 0, col: 0 }] };
  const saved = { ...snapshot, board: draft, revision: 1 };
  const requests: { method: string | undefined; body: unknown }[] = [];
  const client = createGameClient("https://api.example.test", async (_input, init) => {
    requests.push({ method: init?.method, body: JSON.parse(String(init?.body)) });
    return Response.json(init?.method === "POST" ? feedback : saved);
  });

  assert.deepEqual(await saveSoloBoard(client, snapshot, draft, true, () => true),
    { kind: "saved", snapshot: saved, feedback });
  assert.deepEqual(requests, [
    { method: "POST", body: { board: draft } },
    { method: "PATCH", body: { board: draft, revision: 0 } },
  ]);
});
