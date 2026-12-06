#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "Upgrading local database..."
uv run alembic upgrade head

echo "Local database updated to head."