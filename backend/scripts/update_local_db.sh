#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "Upgrading local database..."
python3 -m alembic upgrade head

echo "Local database updated to head."