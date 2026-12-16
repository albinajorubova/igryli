# Sudoku

Монорепозиторий: Vue 3 на фронте, Fastify + Prisma + PostgreSQL на бэке, общая логика судоку в `packages/shared`.

Android-клиент на Expo находится в [`apps/mobile`](./apps/mobile). Он использует тот же API и правила из `packages/shared`.

Новые пользовательские функции добавляем и проверяем в вебе и Android в рамках одного изменения.

## Стек

- **web:** Vue 3, Vite, Pinia, Vue Router, Axios, SCSS modules, FSD
- **api:** Node, Fastify, Zod, Prisma, PostgreSQL
- **shared:** TypeScript-типы, генерация, решатель, проверка конфликтов
- **mobile:** Expo, Expo Router, React Native

## Запуск

Для ежедневной разработки из корня проекта запускайте `pnpm dev:all`. Команда поднимает локальный PostgreSQL через Homebrew (`postgresql@18`), если он ещё не запущен, и запускает API, веб и Expo. В терминале Expo можно отсканировать QR-код или нажать `a` для Android-эмулятора. `Ctrl+C` останавливает приложения, PostgreSQL продолжает работать.

Если база в Docker, используйте `pnpm dev:all --docker` при запущенном Docker. В `apps/api/.env` укажите `DATABASE_URL` из примера для порта `5433`. Для Homebrew используйте порт `5432`.

При первом запуске подготовьте зависимости, `apps/api/.env` по образцу [`apps/api/.env.example`](./apps/api/.env.example) и схему базы.

```bash
nvm use              # Node.js 22; при первом запуске: corepack enable
pnpm install
createdb sudoku       # для запущенного локального PostgreSQL; для Docker: pnpm db:up --wait
pnpm db:generate
pnpm --filter @sudoku/api prisma:deploy
pnpm dev:all
```

После появления новых миграций повторите `pnpm --filter @sudoku/api prisma:deploy` и `pnpm db:generate`. Для запуска отдельных приложений доступны `pnpm dev:api`, `pnpm dev:web` и `pnpm dev:mobile`.

- UI: http://localhost:5173
- API: http://localhost:3001

В веб-версии адрес API можно сменить через **⚙ Настройки → Адрес сервера**. Настройка сохраняется в браузере. Для другого HTTPS-адреса API сервер должен разрешать источник веб-страницы через `CORS_ORIGIN`.

Для проверки входа по коду через API задайте в `apps/api/.env` ключ `RESEND_API_KEY`, адрес отправителя на подтверждённом домене `ACCOUNT_EMAIL_FROM` и случайный `ACCOUNT_CODE_SECRET` (например, `openssl rand -hex 32`). Примените миграции и перезапустите API. Перед открытием входа в интернет ограничьте частоту запросов к `POST /api/account/login-code` по IP на прокси.

Для локального входа без Resend задайте `HOST=127.0.0.1`, `ACCOUNT_EMAIL_LOCAL_FILE=account-mail.log` и случайный `ACCOUNT_CODE_SECRET` в `apps/api/.env`. Запросите код с адресом `player@example.test` и откройте `apps/api/account-mail.log`. Файл содержит последний запрошенный код. Для реальных писем уберите `ACCOUNT_EMAIL_LOCAL_FILE` и настройте Resend.

## Android-разработка

Для Android-эмулятора адрес API по умолчанию — `http://10.0.2.2:3001`. Для физического телефона создайте `apps/mobile/.env.local` по образцу [`apps/mobile/.env.example`](./apps/mobile/.env.example) и укажите в `EXPO_PUBLIC_API_URL` адрес компьютера в локальной сети или тестовый HTTPS API. Телефон и компьютер должны видеть друг друга по сети.

Expo уже запускается через `pnpm dev:all`. Если PostgreSQL и API запущены отдельно, запустите Expo командой `pnpm dev:mobile`.

Оставьте Expo запущенным и один раз откройте проект в Expo Go по QR-коду из терминала. При сохранении `.tsx` и `.ts` файлов Metro пересоберёт JavaScript, а Fast Refresh обновит открытое приложение автоматически. В меню разработчика Expo Go (встряхните телефон) проверьте, что Fast Refresh включён. Если телефон не видит локальный сервер, остановите текущий Expo и запустите `pnpm --filter @sudoku/mobile start --tunnel` при работающих PostgreSQL и API.

Для Android-эмулятора сначала установите Android Studio и создайте виртуальное устройство, затем нажмите `a` в терминале Expo или выполните `pnpm --filter @sudoku/mobile android`. После изменения `EXPO_PUBLIC_API_URL` в `apps/mobile/.env.local` достаточно выполнить **Reload** в меню разработчика; изменения нативной конфигурации или зависимостей требуют новой нативной сборки. Fast Refresh работает в Expo Go или development build, но не в релизном APK.

```bash
pnpm --filter @sudoku/mobile typecheck
pnpm --filter @sudoku/mobile test
pnpm --filter @sudoku/mobile build
```

Команда `build` создаёт Android JS export, а не APK. Нативная сборка и App Links потребуют отдельной настройки перед выпуском. Приложение содержит одиночную игру и совместную комнату; сценарии на реальном Android-устройстве ещё требуют проверки.

В установленном приложении адрес API можно поменять через **⚙ Настройки → Адрес сервера**. Вставьте HTTPS-адрес туннеля и нажмите **Проверить и сохранить**. Приложение запомнит адрес. Сохранённые игры и доступы к комнатам привязаны к адресу сервера.

### Временная игра с другом из другой сети

Другу не нужны исходники проекта: он может открыть мобильное приложение через Expo Go. Ваш компьютер при этом запускает API и PostgreSQL. Для такой проверки нужны два отдельных туннеля: один к API для игровых данных, второй от Expo для загрузки приложения. Туннель к PostgreSQL не создавайте.

1. Запустите PostgreSQL и `pnpm dev:api`. Убедитесь, что в `apps/api/.env` указан работающий `DATABASE_URL`; локальная проверка `http://localhost:3001/health` должна вернуть `{"ok":true}`.
2. Установите [`cloudflared`](https://developers.cloudflare.com/tunnel/downloads/) и в отдельном терминале выполните `cloudflared tunnel --url http://localhost:3001`. Запишите выданный временный адрес `https://…trycloudflare.com` и проверьте его `/health` с телефона через мобильный интернет. [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) работает, пока запущена команда; адрес меняется после нового запуска.
3. В `apps/mobile/.env.local` задайте `EXPO_PUBLIC_API_URL=https://…trycloudflare.com` с фактическим адресом API. Перезапустите Expo командой `pnpm --filter @sudoku/mobile start --tunnel`. Если Expo попросит установить `@expo/ngrok`, выполните предложенную команду установки. Отправьте другу ссылку Expo из терминала или QR-код; обоим понадобится Expo Go на Android.
4. Создайте комнату в приложении и отправьте приглашение через кнопку «Пригласить друга». Друг открывает приложение через Expo Go, вставляет полученную ссылку в поле «Ссылка-приглашение» на главной странице и нажимает «Присоединиться по ссылке». Это не требует автоматического открытия `sudoku://` в Expo Go.

Компьютер, PostgreSQL, API и оба туннеля должны оставаться включёнными во время игры. Это временный способ для проверки, а не постоянный сервер или готовая Android-сборка для установки. Если URL API-туннеля изменился, обновите `EXPO_PUBLIC_API_URL` и перезапустите Expo.

## Структура

```
apps/web          FSD: app / pages / widgets / features / entities / shared
apps/api          Fastify-модули + Prisma
apps/mobile       Expo Router + React Native
packages/shared   типы и правила судоку
```
