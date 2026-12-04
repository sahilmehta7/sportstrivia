#!/bin/sh
set -eu

case "${VERCEL_ENV:-}" in
  production)
    : "${DIRECT_URL:?DIRECT_URL is required for production migrations}"
    npm run prisma:migrate
    ;;
  preview|development)
    echo "Skipping database migrations for $VERCEL_ENV."
    ;;
  *)
    echo "Unrecognized or missing VERCEL_ENV. Cannot determine whether to run database migrations." >&2
    exit 1
    ;;
esac

npm run prisma:generate
exec npm exec -- next build
