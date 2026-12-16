#!/usr/bin/env bash
set -e

case "$*" in
  "")
    if ! pg_isready -q -h 127.0.0.1 -p 5432 -t 1; then
      brew services start postgresql@18
      deadline=$((SECONDS + 15))
      until pg_isready -q -h 127.0.0.1 -p 5432 -t 1; do
        if (( SECONDS >= deadline )); then
          echo "PostgreSQL не отвечает на 127.0.0.1:5432" >&2
          exit 1
        fi
        sleep 1
      done
    fi
    ;;
  --docker)
    pnpm db:up --wait
    ;;
  *)
    echo "Использование: pnpm dev:all [--docker]" >&2
    exit 2
    ;;
esac

# Отдельная группа позволяет остановить Vite и API вместе с их дочерними процессами.
set -m
pnpm dev </dev/null &
dev_pid=$!
trap 'kill -TERM -- "-$dev_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

pnpm dev:mobile
