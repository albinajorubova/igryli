BEGIN;

-- AlterTable
ALTER TABLE "Game" ADD COLUMN "roomId" TEXT;

-- AlterTable
ALTER TABLE "GamePlayer" ADD COLUMN     "roomId" TEXT,
ALTER COLUMN "gameId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "inviteTokenHash" TEXT,
    "inviteRedeemedAt" TIMESTAMP(3),
    "currentGameId" TEXT,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Room" ("id", "inviteTokenHash", "inviteRedeemedAt", "currentGameId")
SELECT "id", "inviteTokenHash", "inviteRedeemedAt", "id" FROM "Game" WHERE "mode" = 'duo';

UPDATE "Game" SET "roomId" = "id" WHERE "mode" = 'duo';

UPDATE "GamePlayer" AS player SET "roomId" = player."gameId", "gameId" = NULL
FROM "Room" AS room WHERE player."gameId" = room."id";

-- Drop the copied columns only after existing room links and player keys are preserved.
DROP INDEX "Game_inviteTokenHash_key";
ALTER TABLE "Game" DROP COLUMN "inviteRedeemedAt", DROP COLUMN "inviteTokenHash";
ALTER TABLE "GamePlayer" ADD CONSTRAINT "GamePlayer_one_scope_check"
CHECK (("gameId" IS NULL) <> ("roomId" IS NULL));

-- CreateIndex
CREATE UNIQUE INDEX "Room_inviteTokenHash_key" ON "Room"("inviteTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Room_currentGameId_key" ON "Room"("currentGameId");

-- CreateIndex
CREATE INDEX "Game_roomId_idx" ON "Game"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "GamePlayer_roomId_seat_key" ON "GamePlayer"("roomId", "seat");

-- CreateIndex
CREATE UNIQUE INDEX "GamePlayer_roomId_accountId_key" ON "GamePlayer"("roomId", "accountId");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_currentGameId_fkey" FOREIGN KEY ("currentGameId") REFERENCES "Game"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamePlayer" ADD CONSTRAINT "GamePlayer_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
