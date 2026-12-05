#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ] || [ -z "${1:-}" ]; then
    echo "Error: migration description is required." >&2
    echo "Usage: ./scripts/create_migration.sh \"description\"" >&2
    echo "Example: ./scripts/create_migration.sh \"add phone column\"" >&2
    exit 1
fi

cd "$(dirname "$0")/.."

echo "Checking model differences against database..."
python3 -m alembic revision --autogenerate -m "$1"

echo "Migration script generated under backend/alembic/versions/."
echo "Next: run ./scripts/update_local_db.sh to update your local database."