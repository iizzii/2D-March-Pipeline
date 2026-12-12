#!/usr/bin/env bash
# Weekly 7-Short Batch Orchestrator (MacBook Air M4 16GB RAM guardrails enforced).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Ensure Homebrew / nvm / venv tools are on PATH
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -n 1)/bin:$ROOT/.venv/bin:$PATH"

# M4 MacBook Air 16GB RAM guardrails: keep Remotion temp bundles inside repo and always purge on exit
export REMOTION_TMP="$ROOT/tmp/remotion-tmp"
export TMPDIR="$REMOTION_TMP"
export TEMP="$REMOTION_TMP"
export TMP="$REMOTION_TMP"
mkdir -p "$REMOTION_TMP" "$ROOT/out" "$ROOT/logs"

BATCH_COUNT="${BATCH_COUNT:-7}"
NO_QUEUE=false
while [ $# -gt 0 ]; do
  case "$1" in
    --count)
      BATCH_COUNT="$2"
      shift 2
      ;;
    --no-queue)
      NO_QUEUE=true
      shift
      ;;
    *)
      shift
      ;;
  esac
done
DATE_STAMP="$(TZ="Asia/Kolkata" date +"%Y%m%d")"
TAG_STAMP="$(TZ="Asia/Kolkata" date +"%Y-%m-%d-%H%M")"
RELEASE_TAG="batch-${TAG_STAMP}"
BATCH_TMP="$ROOT/tmp/batch_${DATE_STAMP}"
BATCH_OUT="$ROOT/out/batch_${DATE_STAMP}"
LOG_FILE="$ROOT/logs/batch_${TAG_STAMP}.log"
mkdir -p "$BATCH_TMP" "$BATCH_OUT"

purge_bundles() {
  rm -rf "$REMOTION_TMP"/remotion-webpack-bundle-* 2>/dev/null || true
}
cleanup() {
  purge_bundles
}
trap cleanup EXIT

# Mirror stdout/stderr to batch log
exec > >(tee -a "$LOG_FILE") 2>&1

echo "================================================================"
echo " fiblets — Weekly Comedy Shorts Batch ($RELEASE_TAG)"
echo "================================================================"

# ---- 1. Preflight checks ----
echo "[1/7] Running preflight checks..."
ENV_FILE=""
if [ -f "$ROOT/.env" ]; then
  ENV_FILE="$ROOT/.env"
elif [ -f "$HOME/.fiblets/.env" ]; then
  ENV_FILE="$HOME/.fiblets/.env"
fi
if [ -n "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

if [ -z "${OPENROUTER_API_KEY:-}${GROQ_API_KEY:-}${MISTRAL_API_KEY:-}${NVIDIA_API_KEY:-}${DEEPSEEK_API_KEY:-}${GEMINI_API_KEY:-}${OLLAMA_MODEL:-}" ]; then
  echo "ERROR: No LLM API key configured in .env, ~/.fiblets/.env, or environment (add OPENROUTER_API_KEY, GROQ_API_KEY, GEMINI_API_KEY, etc.)."
  exit 1
fi

for cmd in node npm npx python3 ffmpeg ffprobe gh git; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '$cmd' not found on PATH."
    exit 1
  fi
done

PYTHON_BIN="$ROOT/.venv/bin/python"
if [ ! -x "$PYTHON_BIN" ]; then
  PYTHON_BIN="$(command -v python3)"
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "ERROR: GitHub CLI is not authenticated. Run: gh auth login"
  exit 1
fi

FREE_GB="$(df -k "$ROOT" | awk 'NR==2 {print int($4 / 1048576)}')"
if [ "$FREE_GB" -lt 5 ]; then
  echo "ERROR: Less than 5 GB free disk space (${FREE_GB} GB available)."
  exit 1
fi
echo "  Disk free: ${FREE_GB} GB | Node: $(node -v) | Python: $($PYTHON_BIN --version)"

echo "  Syncing repo state with origin/main..."
git pull --rebase origin main || echo "  [warn] git pull --rebase skipped (ensure origin/main is initialized)"

# Prefer system Chrome on macOS for Metal ANGLE GPU acceleration
CHROME_ARG=()
if [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then
  CHROME_ARG=(--browser-executable="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
fi

# ---- 2. Generate 7 scripts ----
echo "[2/7] Generating ${BATCH_COUNT} original comedy scripts..."
"$PYTHON_BIN" "$ROOT/scripts/generate_batch.py" --count "$BATCH_COUNT" --out-dir "$BATCH_TMP"

EP_IDS=($("$PYTHON_BIN" -c "import json; m=json.load(open('$BATCH_TMP/manifest.json')); print(' '.join(e['episode_id'] for e in m['episodes']))"))
if [ "${#EP_IDS[@]}" -eq 0 ]; then
  echo "ERROR: No episodes generated."
  exit 1
fi

# ---- 3. Sequential Audio Synthesis + M4 GPU Render + QA Gate ----
echo "[3/7] Rendering ${#EP_IDS[@]} Shorts sequentially (concurrency=2, gl=angle)..."
PASSED_IDS=()
FAILED_IDS=()

render_one() {
  local ep_id="$1"
  local raw_json="$BATCH_TMP/${ep_id}.json"
  local mix_wav="$BATCH_TMP/${ep_id}_mix.wav"
  local silent_mp4="$BATCH_TMP/${ep_id}_video.mp4"
  local final_mp4="$BATCH_OUT/${ep_id}.mp4"

  "$PYTHON_BIN" "$ROOT/scripts/synthesize_audio.py" \
    --episode "$raw_json" \
    --out-json "$ROOT/src/data/episode.json" \
    --out-wav "$mix_wav"

  # Keep synced timing copy in batch folder too
  cp "$ROOT/src/data/episode.json" "$raw_json"

  npx remotion render src/index.ts ComedyShort "$silent_mp4" \
    --concurrency=2 \
    --gl=angle \
    --image-format=png \
    --codec=h264 \
    --pixel-format=yuv420p \
    "${CHROME_ARG[@]}"

  purge_bundles

  # Mux mastered -14 LUFS audio cleanly onto H.264 video (Remotion writes a silent track)
  ffmpeg -y -v error \
    -i "$silent_mp4" \
    -i "$mix_wav" \
    -map 0:v:0 -map 1:a:0 \
    -c:v copy \
    -c:a aac -b:a 192k -ar 48000 \
    -movflags +faststart \
    "$final_mp4"

  rm -f "$silent_mp4" "$mix_wav"

  "$PYTHON_BIN" "$ROOT/scripts/qa_gate.py" "$final_mp4"
}

idx=0
for ep_id in "${EP_IDS[@]}"; do
  idx=$((idx + 1))
  echo "----------------------------------------------------------------"
  echo "  Episode ${idx}/${#EP_IDS[@]}: ${ep_id}"
  if render_one "$ep_id"; then
    echo "  [PASS] ${ep_id}"
    PASSED_IDS+=("$ep_id")
  else
    echo "  [RETRY] ${ep_id} failed QA/render; retrying once..."
    purge_bundles
    if render_one "$ep_id"; then
      echo "  [PASS on retry] ${ep_id}"
      PASSED_IDS+=("$ep_id")
    else
      echo "  [FAIL] Skipping ${ep_id} after retry."
      FAILED_IDS+=("$ep_id")
    fi
  fi
done

if [ "${#PASSED_IDS[@]}" -eq 0 ]; then
  echo "ERROR: Zero episodes passed QA. Aborting release upload."
  exit 1
fi

if [ "$NO_QUEUE" = "true" ]; then
  echo "[4/7] --no-queue set: skipping GitHub Release upload and state/queue.json push."
  echo "Rendered MP4s ready in: ${BATCH_OUT}"
  rm -rf "$BATCH_TMP"
  purge_bundles
  exit 0
fi

# ---- 4. Upload passed MP4s to GitHub Release ----
echo "[4/7] Uploading ${#PASSED_IDS[@]} MP4s to GitHub Release '${RELEASE_TAG}'..."
UPLOAD_FILES=()
for ep_id in "${PASSED_IDS[@]}"; do
  UPLOAD_FILES+=("$BATCH_OUT/${ep_id}.mp4")
done

gh release create "$RELEASE_TAG" "${UPLOAD_FILES[@]}" \
  --title "Weekly Batch ${RELEASE_TAG}" \
  --notes "Automated ${#PASSED_IDS[@]}-day animated comedy batch (QA verified)."

ASSETS_JSON="$BATCH_TMP/release_assets.json"
gh release view "$RELEASE_TAG" --json assets > "$ASSETS_JSON"

# ---- 5. Auto-fill 7-day state/queue.json & state/history.json ----
echo "[5/7] Updating state/queue.json and state/history.json (IST schedule)..."
"$PYTHON_BIN" "$ROOT/scripts/update_queue_state.py" \
  --manifest "$BATCH_TMP/manifest.json" \
  --release-tag "$RELEASE_TAG" \
  --assets-json "$ASSETS_JSON" \
  --passed-ids "${PASSED_IDS[@]}"

# ---- 6. Commit & push ONLY state JSONs ----
echo "[6/7] Committing and pushing state/queue.json & state/history.json..."
git add state/queue.json state/history.json
git commit -m "chore: queue ${#PASSED_IDS[@]} episodes (${RELEASE_TAG})"
git push origin main

# ---- 7. Cleanup & macOS notification ----
echo "[7/7] Cleaning temporary batch files..."
rm -rf "$BATCH_TMP"
purge_bundles
# Prune local out/batch_* folders older than 14 days
find "$ROOT/out" -maxdepth 1 -type d -name "batch_*" -mtime +14 -exec rm -rf {} + 2>/dev/null || true

SUMMARY_MSG="${#PASSED_IDS[@]} Shorts Rendered & Scheduled on GitHub (${RELEASE_TAG})"
if [ "${#FAILED_IDS[@]}" -gt 0 ]; then
  SUMMARY_MSG="${SUMMARY_MSG} | Skipped: ${FAILED_IDS[*]}"
fi
echo "DONE: ${SUMMARY_MSG}"
osascript -e "display notification \"${SUMMARY_MSG}\" with title \"fiblets\"" 2>/dev/null || true
