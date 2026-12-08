import assert from "node:assert/strict";
import test from "node:test";
import { parseRoomInvite } from "@/features/join-room/model/invite-link";

test("the browser join form accepts web and Android invitations with the token in the fragment", () => {
  const token = "a".repeat(43);
  for (const prefix of ["http://localhost:5173", "https://sudoku.example", "sudoku://"]) {
    assert.deepEqual(parseRoomInvite(` ${prefix}/game/room-1#invite=${token} `), { id: "room-1", token });
  }
  for (const link of [
    "https://sudoku.example/game/room-1",
    `https://sudoku.example/game/room-1?invite=${token}`,
    `https://sudoku.example/game/%2e%2e#invite=${token}`,
    "https://sudoku.example/game/room-1#invite=invalid",
  ]) {
    assert.equal(parseRoomInvite(link), null, link);
  }
});
