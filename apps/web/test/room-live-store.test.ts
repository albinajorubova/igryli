import assert from "node:assert/strict";
import test from "node:test";
import { AxiosError } from "axios";
import { cloneBoard, type CellMoveCommand, type GameView, type RoomSnapshot, type SocketEvent } from "@sudoku/shared";
import { gameApi } from "@/entities/game/api/game";
import { RoomLive, type RoomConnectionState } from "@/entities/game/model/room-live";
import { http } from "@/shared/api/http";
import { createRoomStore, credential, deferred, FakeSocket, mockRoomApi, nextTurn, room,
  setupRoomBrowser, ticket } from "./support/room-live";

test("the web store opens the lobby first and connects only after a game starts", async (t) => {
  setupRoomBrowser(t);
  const lobby = { mode: "lobby" as const, id: room.id, selfSeat: room.selfSeat, gameId: null,
    players: room.players, settings: room.settings, settingsRevision: 0, readySeats: [] };
  t.mock.method(gameApi, "createLobby", async () => ({ lobby, playerCredential: credential, inviteToken: "i".repeat(43) }));
  let view: GameView = lobby;
  t.mock.method(gameApi, "get", async () => view);
  t.mock.method(gameApi, "socketTicket", async () => ({ ticket, expiresAt: room.createdAt }));
  const store = createRoomStore(t);
  assert.equal(await store.createLobby(), room.id);
  await store.load(room.id);
  assert.equal(store.lobby?.id, room.id);
  assert.equal(store.game, null);
  assert.equal(FakeSocket.instances.length, 0);
  view = room;
  await store.load(room.id);
  await nextTurn();
  assert.equal(store.lobby, null);
  assert.equal(store.game?.id, room.id);
  assert.equal(FakeSocket.instances.length, 1);
});

test("a new game in the same room resets the displayed revision and keeps earlier moves", async (t) => {
  setupRoomBrowser(t);
  const priorMove = { gameId: room.id, revision: 1, actorSeat: 2, row: 0, col: 1, value: 6 } as const;
  const source = { ...room, roomId: room.id, revision: 9, isComplete: true, moves: [priorMove] };
  const next = { ...room, id: "new-game", roomId: room.id, moves: [priorMove] };
  mockRoomApi(t, async () => source);
  t.mock.method(gameApi, "move", async (id: string, command: CellMoveCommand, token: string) => {
    assert.equal(id, next.id);
    assert.equal(token, credential);
    return { ...command, actorSeat: 1 as const, revision: 1, isComplete: false };
  });
  const store = createRoomStore(t);
  await store.load(room.id);
  await nextTurn();
  const socket = FakeSocket.instances[0];
  socket.emit({ type: "room.snapshot", snapshot: source, connectedSeats: [1, 2] });
  socket.emit({ type: "room.snapshot", snapshot: next, connectedSeats: [1, 2] });
  assert.equal(store.room?.revision, 0);
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(store.room?.board[0][0], 5);
  assert.deepEqual(store.roomMoves.map(({ gameId, revision }) => [gameId, revision]), [[next.id, 1], [source.id, 1]]);
});

test("room edits wait for a snapshot, apply remote moves and resync on a revision gap", async (t) => {
  setupRoomBrowser(t);
  let persisted = room;
  let reads = 0;
  mockRoomApi(t, async () => { reads += 1; return persisted; });
  t.mock.method(gameApi, "move", async (_id: string, command: CellMoveCommand) => {
    const { expectedValue, ...move } = command;
    assert.equal(expectedValue, 0);
    return { ...move, actorSeat: 1 as const, revision: 1, isComplete: false };
  });
  const store = createRoomStore(t);
  await store.load(room.id);
  assert.equal(store.canEdit, false);
  await nextTurn();
  const socket = FakeSocket.instances[0];
  assert.ok(socket);
  assert.deepEqual(socket.protocols, ["sudoku.v1", `ticket.${ticket}`]);
  socket.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1, 2] });
  assert.equal(store.canEdit, true);
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(store.room?.board[0][0], 5);
  assert.equal(store.room?.revision, 1);
  const remoteMove = { type: "cell.changed", mutationId: "4fb8bf78-cdc1-40c6-a887-9686eb3203bb", revision: 2,
    actorSeat: 2, row: 0, col: 0, value: 0, isComplete: false } as const;
  socket.emit(remoteMove);
  socket.emit(remoteMove);
  assert.deepEqual(store.roomMoves.map(({ revision, actorSeat }) => [revision, actorSeat]), [[2, 2], [1, 1]]);
  assert.equal(store.room?.board[0][0], 0);
  const board = cloneBoard(room.board);
  board[0][1] = 4;
  persisted = { ...room, board, revision: 4, moves: [
    { gameId: room.id, revision: 4, actorSeat: 2, row: 0, col: 1, value: 4 },
    { gameId: room.id, revision: 3, actorSeat: 1, row: 0, col: 1, value: 3 },
    ...store.roomMoves,
  ] };
  socket.emit({ type: "cell.changed", mutationId: "4fb8bf78-cdc1-40c6-a887-9686eb3203bb", revision: 4,
    actorSeat: 2, row: 0, col: 1, value: 3, isComplete: false });
  assert.equal(store.canEdit, false);
  await nextTurn();
  assert.equal(reads, 2);
  assert.equal(store.room?.board[0][1], 4);
  socket.close();
  assert.equal(store.canEdit, false);
  await new Promise<void>((resolve) => setTimeout(resolve, 1100));
  const reconnected = FakeSocket.instances[1];
  assert.ok(reconnected);
  reconnected.emit({ type: "room.snapshot", snapshot: persisted, connectedSeats: [1] });
  assert.equal(store.canEdit, true);
  assert.equal(store.room?.board[0][1], 4);
  assert.deepEqual(store.roomMoves.map((move) => move.revision), [4, 3, 2, 1]);
  await store.load(room.id);
  assert.deepEqual(store.roomMoves.map((move) => move.revision), [4, 3, 2, 1]);
  store.stopRoomLive();
  assert.equal(store.canEdit, false);
});

test("the room timer uses the same finish time live and after reload", async (t) => {
  setupRoomBrowser(t);
  let persisted = room;
  mockRoomApi(t, async () => persisted);
  const store = createRoomStore(t);
  await store.load(room.id);
  await nextTurn();
  const socket = FakeSocket.instances[0];
  socket.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1, 2] });

  const completedAt = new Date(Date.parse(room.createdAt) + 300_000).toISOString();
  socket.emit({ type: "cell.changed", mutationId: crypto.randomUUID(), revision: 1,
    actorSeat: 2, row: 0, col: 0, value: 5, isComplete: true, completedAt });
  assert.equal(store.elapsedSeconds, 300);
  socket.emit({ type: "game.completed", revision: 1, actorSeat: 2, completedAt });
  assert.equal(store.elapsedSeconds, 300);

  const board = cloneBoard(room.board);
  board[0][0] = 5;
  persisted = { ...room, board, revision: 1, isComplete: true, updatedAt: completedAt };
  await store.load(room.id);
  assert.equal(store.elapsedSeconds, 300);
});

test("a second revision gap during a delayed snapshot keeps editing disabled", async (t) => {
  setupRoomBrowser(t);
  const delayed = deferred<RoomSnapshot>();
  let reads = 0;
  mockRoomApi(t, async () => ++reads === 1 ? room : delayed.promise);
  const store = createRoomStore(t);
  await store.load(room.id);
  await nextTurn();
  const socket = FakeSocket.instances[0];
  socket.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1, 2] });
  const event = (revision: number): SocketEvent => ({ type: "cell.changed", mutationId: crypto.randomUUID(),
    revision, actorSeat: 2, row: 0, col: 0, value: 5, isComplete: false });
  socket.emit(event(3));
  socket.emit(event(5));
  delayed.resolve({ ...room, revision: 3 });
  await nextTurn();
  assert.equal(store.canEdit, false);
  assert.notEqual(store.roomConnection, "ready");
  await new Promise<void>((resolve) => setTimeout(resolve, 1100));
  const reconnected = FakeSocket.instances[1];
  assert.ok(reconnected);
  reconnected.emit({ type: "room.snapshot", snapshot: { ...room, revision: 5 }, connectedSeats: [1, 2] });
  assert.equal(store.room?.revision, 5);
  assert.equal(store.canEdit, true);
  store.stopRoomLive();
});

test("a move timeout retries the identical mutation and keeps one committed revision", async (t) => {
  setupRoomBrowser(t);
  mockRoomApi(t);
  const commands: string[] = [];
  const adapter = http.defaults.adapter;
  t.after(() => { http.defaults.adapter = adapter; });
  http.defaults.adapter = async (config) => {
    assert.equal(config.timeout, 10_000);
    const command: CellMoveCommand = JSON.parse(config.data);
    commands.push(command.mutationId);
    if (commands.length === 1) throw new AxiosError("response timed out", AxiosError.ECONNABORTED, config);
    return { data: { ...command, actorSeat: 1, revision: 1, isComplete: false },
      status: 200, statusText: "OK", headers: {}, config };
  };
  const store = createRoomStore(t);
  await store.load(room.id);
  await nextTurn();
  FakeSocket.instances[0].emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1, 2] });
  store.select({ row: 0, col: 0 });
  await store.setValue(5);
  assert.equal(commands.length, 2);
  assert.equal(commands[0], commands[1]);
  assert.equal(store.room?.revision, 1);
  assert.equal(store.room?.board[0][0], 5);
  assert.equal(store.messageTone, "info");
  store.stopRoomLive();
});

test("late room check is ignored after another move or session change", async (t) => {
  setupRoomBrowser(t);
  type Result = { isCorrect: boolean; isComplete: boolean; hasConflicts: boolean; correctCells: []; incorrectCells: [] };
  const firstCheck = deferred<Result>();
  const secondCheck = deferred<Result>();
  const checks = [firstCheck, secondCheck];
  mockRoomApi(t);
  t.mock.method(gameApi, "checkRoom", async () => checks.shift()!.promise);
  const store = createRoomStore(t);
  await store.load(room.id);
  await nextTurn();
  const socket = FakeSocket.instances.at(-1)!;
  socket.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1, 2] });
  const first = store.check();
  socket.emit({ type: "cell.changed", mutationId: crypto.randomUUID(), revision: 1,
    actorSeat: 2, row: 0, col: 0, value: 5, isComplete: false });
  firstCheck.resolve({ isCorrect: true, isComplete: true, hasConflicts: false, correctCells: [], incorrectCells: [] });
  await first;
  assert.notEqual(store.messageTone, "success");
  const second = store.check();
  await store.load(room.id);
  secondCheck.resolve({ isCorrect: true, isComplete: true, hasConflicts: false, correctCells: [], incorrectCells: [] });
  await second;
  assert.equal(store.checking, false);
  assert.equal(store.message, "");
  store.stopRoomLive();
});

test("solo hints and lives do not carry into a room or the next solo game", async (t) => {
  setupRoomBrowser(t, [
    ["sudoku-play-solo-one", JSON.stringify({ mode: "lives", feedback: "always", hints: true,
      startedAt: Date.now(), finishedAt: null })],
    ["sudoku-lives-solo-one", "1"],
  ]);
  mockRoomApi(t, async (id: string) => id === room.id ? room : {
    id, puzzle: room.puzzle, board: room.board, difficulty: room.difficulty,
    isComplete: room.isComplete, createdAt: room.createdAt, updatedAt: room.updatedAt,
    mode: "solo" as const, revision: 0,
  });
  t.mock.method(gameApi, "check", async () => ({ isCorrect: false, isComplete: false, hasConflicts: false,
    correctCells: [], incorrectCells: [{ row: 0, col: 0 }] }));
  const store = createRoomStore(t);
  await store.load("solo-one");
  await nextTurn();
  assert.equal(store.playMode, "lives");
  assert.equal(store.lives, 1);
  assert.equal(store.cells[0][0].incorrect, true);
  await store.load(room.id);
  assert.equal(store.playMode, "relaxed");
  assert.equal(store.showHints, false);
  assert.equal(store.lives, 3);
  assert.equal(store.cells[0][0].incorrect, false);
  await store.load("solo-two");
  assert.equal(store.playMode, "relaxed");
  assert.equal(store.cells[0][0].incorrect, false);
});

test("duo lives and feedback come from the room snapshot and committed moves", async (t) => {
  setupRoomBrowser(t);
  const liveRoom = { ...room, settings: { difficulty: "easy" as const, playMode: "lives" as const,
    feedbackMode: "always" as const, hints: false }, remainingLives: 2 };
  mockRoomApi(t, async () => liveRoom);
  t.mock.method(gameApi, "checkRoom", async () => ({ isCorrect: false, isComplete: false, hasConflicts: false,
    correctCells: [], incorrectCells: [{ row: 0, col: 0 }] }));
  const store = createRoomStore(t);
  await store.load(room.id);
  await nextTurn();
  assert.equal(store.playMode, "lives");
  assert.equal(store.lives, 2);
  assert.equal(store.cells[0][0].incorrect, true);
  const socket = FakeSocket.instances[0];
  socket.emit({ type: "room.snapshot", snapshot: liveRoom, connectedSeats: [1, 2] });
  socket.emit({ type: "cell.changed", mutationId: crypto.randomUUID(), revision: 1,
    actorSeat: 2, row: 0, col: 0, value: 5, isComplete: false, remainingLives: 1 });
  assert.equal(store.lives, 1);
  socket.emit({ type: "cell.changed", mutationId: crypto.randomUUID(), revision: 2,
    actorSeat: 2, row: 0, col: 1, value: 4, isComplete: false, remainingLives: 0 });
  assert.equal(store.lives, 0);
  assert.equal(store.canEdit, false);
});

test("permanent ticket failures stop reconnecting and explain recovery", async (t) => {
  setupRoomBrowser(t);
  for (const [status, expected] of [[401, "unauthorized"], [404, "missing"]] as const) {
    FakeSocket.instances = [];
    const get = t.mock.method(gameApi, "get", async () => room);
    let tickets = 0;
    const ticket = t.mock.method(gameApi, "socketTicket", async () => {
      tickets += 1;
      throw Object.assign(new Error("permanent failure"), { isAxiosError: true, response: { status } });
    });
    const store = createRoomStore(t);
    await store.load(room.id);
    await nextTurn();
    assert.equal(store.roomConnection, expected);
    assert.equal(store.canEdit, false);
    assert.equal(store.messageTone, "error");
    assert.match(store.message, status === 401 ? /ссылку-приглашение/ : /новую игру/);
    await new Promise<void>((resolve) => setTimeout(resolve, 1100));
    assert.equal(tickets, 1);
    assert.equal(FakeSocket.instances.length, 0);
    store.stopRoomLive();
    get.mock.restore();
    ticket.mock.restore();
  }
});

test("a silent open socket is replaced and editing waits for another snapshot", async (t) => {
  setupRoomBrowser(t);
  let tickets = 0;
  t.mock.method(gameApi, "socketTicket", async () => {
    tickets += 1;
    return { ticket, expiresAt: room.createdAt };
  });
  const states: RoomConnectionState[] = [];
  const live = new RoomLive(room.id, credential, (state) => states.push(state), () => {}, {
    retryMs: 10, snapshotMs: 100, watchdogMs: 20,
  });
  t.after(() => live.stop());
  live.start();
  await nextTurn();
  const first = FakeSocket.instances[0];
  assert.ok(first);
  first.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1] });
  assert.equal(states.at(-1), "ready");
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  assert.equal(tickets, 2);
  assert.equal(FakeSocket.instances.length, 2);
  assert.notEqual(states.at(-1), "ready");
  FakeSocket.instances[1].emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1] });
  assert.equal(states.at(-1), "ready");
});

test("heartbeats keep an idle room socket connected without new tickets", async (t) => {
  setupRoomBrowser(t);
  let tickets = 0;
  t.mock.method(gameApi, "socketTicket", async () => {
    tickets += 1;
    return { ticket, expiresAt: room.createdAt };
  });
  const states: RoomConnectionState[] = [];
  const live = new RoomLive(room.id, credential, (state) => states.push(state), () => {}, {
    retryMs: 10, snapshotMs: 100, watchdogMs: 100,
  });
  t.after(() => live.stop());
  live.start();
  await nextTurn();
  const socket = FakeSocket.instances[0];
  socket.emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1] });
  for (let index = 0; index < 6; index += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    socket.emit({ type: "room.heartbeat" });
  }
  assert.equal(states.at(-1), "ready");
  assert.equal(tickets, 1);
  assert.equal(FakeSocket.instances.length, 1);
});

test("temporary ticket failure and missing first snapshot both retry", async (t) => {
  setupRoomBrowser(t);
  let attempts = 0;
  t.mock.method(gameApi, "socketTicket", async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary outage");
    return { ticket, expiresAt: room.createdAt };
  });
  const states: RoomConnectionState[] = [];
  const live = new RoomLive(room.id, credential, (state) => states.push(state), () => {}, {
    retryMs: 10, snapshotMs: 25, watchdogMs: 100,
  });
  t.after(() => live.stop());
  live.start();
  await new Promise<void>((resolve) => setTimeout(resolve, 15));
  assert.equal(attempts, 2);
  assert.equal(FakeSocket.instances.length, 1);
  assert.notEqual(states.at(-1), "ready");
  await new Promise<void>((resolve) => setTimeout(resolve, 40));
  assert.equal(FakeSocket.instances.length, 2);
  FakeSocket.instances[1].emit({ type: "room.snapshot", snapshot: room, connectedSeats: [1] });
  assert.equal(states.at(-1), "ready");
});
