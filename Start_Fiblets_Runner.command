#!/usr/bin/env bash
# 1-click manual GitHub Actions Self-Hosted Runner launcher for Fiblets (macOS Apple Silicon).
set -euo pipefail

RUNNER_SH="$HOME/actions-runner/run.sh"
if [ ! -x "$RUNNER_SH" ]; then
  echo "ERROR: $RUNNER_SH not found."
  echo ""
  echo "One-time setup (see SETUP.md -> Self-Hosted Mac Runner Setup):"
  echo "  1. Go to https://github.com/iizzii/fiblets/settings/actions/runners/new"
  echo "  2. Download & extract macOS ARM64 runner into ~/actions-runner"
  echo "  3. Run: cd ~/actions-runner && ./config.sh --url https://github.com/iizzii/fiblets --token YOUR_TOKEN --ephemeral"
  echo ""
  read -r -n 1 -s -p "Press any key to close..."
  exit 1
fi

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "Starting Fiblets self-hosted Mac runner (kept awake via caffeinate)..."
echo "Trigger a render at: https://github.com/iizzii/fiblets/actions/workflows/render-on-mac.yml"
echo "Press Ctrl+C to stop the runner when finished (or configure with --ephemeral to auto-exit)."
echo ""

caffeinate -i -m "$RUNNER_SH"
