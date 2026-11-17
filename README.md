# Sudoku

Монорепозиторий: Vue 3 на фронте, Fastify + Prisma + PostgreSQL на бэке, общая логика судоку в `packages/shared`.

## Стек

- **web:** Vue 3, Vite, Pinia, Vue Router, Axios, SCSS modules, FSD
- **api:** Node, Fastify, Zod, Prisma, PostgreSQL
- **shared:** TypeScript-типы, генерация, решатель, проверка конфликтов

## Запуск

```bash
pnpm install
createdb sudoku   # или: pnpm db:up  (Docker, порт 5433)
pnpm --filter @sudoku/api prisma:generate
pnpm --filter @sudoku/api exec prisma migrate deploy
pnpm dev
```

- UI: http://localhost:5173
- API: http://localhost:3001

## Структура

```
apps/web          FSD: app / pages / widgets / features / entities / shared
apps/api          Fastify-модули + Prisma
packages/shared   типы и правила судоку
```
