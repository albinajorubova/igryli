-- AlterTable
ALTER TABLE "GamePlayer" ADD COLUMN     "accountId" TEXT;

-- CreateIndex
CREATE INDEX "GamePlayer_accountId_idx" ON "GamePlayer"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "GamePlayer_gameId_accountId_key" ON "GamePlayer"("gameId", "accountId");

-- AddForeignKey
ALTER TABLE "GamePlayer" ADD CONSTRAINT "GamePlayer_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
