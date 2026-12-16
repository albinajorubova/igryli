-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "guestReady" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "hostReady" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lobbySettings" JSONB,
ADD COLUMN     "settingsRevision" INTEGER NOT NULL DEFAULT 0;
