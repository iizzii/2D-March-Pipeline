#!/usr/bin/env bash
# Double-clickable macOS launcher that opens the fiblets Web Studio in your browser.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -d "$ROOT/.venv/bin" ]; then
  export PATH="$ROOT/.venv/bin:$PATH"
fi

PORT="${STUDIO_PORT:-8765}"
URL="http://127.0.0.1:${PORT}"

# Stop any previous studio_server instance on this port so double-clicking always loads the latest UI
lsof -tiTCP:"${PORT}" -sTCP:LISTEN | xargs kill 2>/dev/null || true
sleep 0.3

# Open browser after 1.5s once server binds
(sleep 1.5 && open "$URL") &

echo "Starting fiblets Web Studio at $URL ..."
echo "Keep this Terminal window open while rendering (Mac kept awake via caffeinate)."
echo "Press Ctrl+C to stop the Studio server."
echo ""

PYTHON_BIN="$ROOT/.venv/bin/python"
[ -x "$PYTHON_BIN" ] || PYTHON_BIN="$(command -v python3)"
exec caffeinate -i -m "$PYTHON_BIN" "$ROOT/scripts/studio_server.py"
