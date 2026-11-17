-- CreateTable
CREATE TABLE "Game" (
    "id" TEXT NOT NULL,
    "puzzle" JSONB NOT NULL,
    "solution" JSONB NOT NULL,
    "board" JSONB NOT NULL,
    "difficulty" TEXT NOT NULL,
    "isComplete" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Game_pkey" PRIMARY KEY ("id")
);
