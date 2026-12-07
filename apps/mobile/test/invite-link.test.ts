import assert from "node:assert/strict";
import { test } from "node:test";
import { createInviteLink, inviteFromUrl, parseInviteLink } from "../src/features/start-game/model/invite-link";

const token = "A".repeat(43);

test("room invitation uses a fragment and matches only the intended game", () => {
  const webLink = createInviteLink("game-1", token, "https://sudoku.example/");
  assert.equal(webLink, "https://sudoku.example/game/game-1#invite=" + token);
  assert.equal(inviteFromUrl(webLink, "game-1"), token);
  assert.equal(inviteFromUrl(webLink, "game-12"), null);
  assert.equal(inviteFromUrl(webLink, "game"), null);
  assert.equal(inviteFromUrl("https://sudoku.example/game/game-1#invite=short", "game-1"), null);
  const nativeLink = createInviteLink("game-1", token, null);
  assert.equal(inviteFromUrl(nativeLink, "game-1"), token);
  assert.deepEqual(parseInviteLink(nativeLink), { id: "game-1", invite: token });
  assert.deepEqual(parseInviteLink("  " + webLink + "  "), { id: "game-1", invite: token });
  assert.equal(parseInviteLink("game-1"), null);
  assert.equal(parseInviteLink("https://sudoku.example/game/game-1#invite=short"), null);
  assert.equal(parseInviteLink("https://sudoku.example/other/game-1#invite=" + token), null);
});
