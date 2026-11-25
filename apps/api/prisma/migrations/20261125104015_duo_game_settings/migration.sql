-- AlterTable
ALTER TABLE "Game" ADD COLUMN     "remainingLives" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "settings" JSONB;
