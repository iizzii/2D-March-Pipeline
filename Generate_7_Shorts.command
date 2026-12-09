#!/usr/bin/env bash
# Double-clickable 1-click macOS Terminal launcher for weekly 7-Short batch generation.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# Load Homebrew, nvm, and local Python venv cleanly when double-clicked from Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh"
fi
if [ -d "$ROOT/.venv/bin" ]; then
  export PATH="$ROOT/.venv/bin:$PATH"
fi

echo "Starting 2D-March-Pipeline weekly batch (Mac kept awake via caffeinate)..."
echo "Repo: $ROOT"
echo ""

set +e
caffeinate -i -m bash "$ROOT/scripts/run_weekly_batch.sh"
EXIT_CODE=$?
set -e

echo ""
if [ "$EXIT_CODE" -eq 0 ]; then
  echo "All done! You can safely close this window or let your Mac sleep."
else
  echo "Batch exited with code $EXIT_CODE. Check logs/ for details."
fi
read -r -n 1 -s -p "Press any key to close..."
echo ""
exit "$EXIT_CODE"
