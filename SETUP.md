# Setup Guide — fiblets

Complete 1-click weekly animated comedy Shorts studio (MacBook Air M4 builder + GitHub Actions daily publisher to YouTube Shorts & Instagram Reels).

---

## 1. macOS Prerequisites (One-Time)

Install core CLI tools via Homebrew:

```bash
brew install node python@3.11 ffmpeg gh
```

Authenticate GitHub CLI (used to upload weekly MP4s to GitHub Releases):

```bash
gh auth login
```

Install Node & Python dependencies inside the repository:

```bash
npm install
python3.11 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Confirm Google Chrome is installed at `/Applications/Google Chrome.app` (used automatically with `--gl=angle` for Apple Metal GPU rendering on M4).

---

## 2. Local `.env` Configuration

Copy the template and fill in your local keys:

```bash
cp .env.example .env
```

Required for weekly local generation:
- `GEMINI_API_KEY` — Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)
- `GEMINI_MODEL` — defaults to `gemini-2.5-flash`

Optional (higher-tier voices; defaults to free `edge-tts` if left blank):
- `ELEVENLABS_API_KEY`
- `ELEVENLABS_VOICE_SAM`, `ELEVENLABS_VOICE_LEO`, `ELEVENLABS_VOICE_MAYA`, `ELEVENLABS_VOICE_BOSS`

---

## 3. Minting Publishing Tokens (One-Time)

### A. YouTube Shorts (`YT_REFRESH_TOKEN`)
1. In Google Cloud Console, enable **YouTube Data API v3**.
2. Create an **OAuth 2.0 Client ID** (Application type: **Desktop app**).
3. Put `YT_CLIENT_ID` and `YT_CLIENT_SECRET` in your local `.env`.
4. Run:
   ```bash
   .venv/bin/python scripts/setup_youtube_oauth.py
   ```
5. Complete the browser consent screen and copy the printed `YT_REFRESH_TOKEN`.

### B. Instagram Reels (`IG_USER_ID` & `IG_ACCESS_TOKEN`)
1. Ensure your Instagram account is a **Business** or **Creator** account linked to a Facebook Page.
2. In Meta for Developers, create an app with permissions:
   - `instagram_basic`
   - `instagram_content_publish`
   - `pages_show_list`
3. Generate a **long-lived Page/User Access Token** (60-day or System User permanent token) and note your Instagram Business Account ID (`IG_USER_ID`).
4. Put both in `.env` and verify:
   ```bash
   .venv/bin/python scripts/check_ig_token.py
   ```
5. **Important:** Your GitHub repository (`iizzii/fiblets`) must be **public** so Instagram's Graph API servers can fetch the Release MP4 directly via `asset_download_url`.

---

## 4. GitHub Repository Secrets

Go to **GitHub → Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret | Description |
|---|---|
| `YT_CLIENT_ID` | Google OAuth Desktop Client ID |
| `YT_CLIENT_SECRET` | Google OAuth Desktop Client Secret |
| `YT_REFRESH_TOKEN` | Refresh token minted by `scripts/setup_youtube_oauth.py` |
| `YT_PRIVACY_STATUS` | `public` (recommended), `unlisted`, or `private` |
| `IG_USER_ID` | Instagram Business Account ID |
| `IG_ACCESS_TOKEN` | Long-lived Meta Graph API v21.0 access token |

(`GITHUB_TOKEN` is injected automatically by GitHub Actions with `contents: write`.)

---

## 5. Weekly 1-Click Run (Mac)

Double-click **`Generate_7_Shorts.command`** in Finder (or run `bash scripts/run_weekly_batch.sh`).

What it does automatically:
1. Pulls latest `state/queue.json` from `main`.
2. Generates 7 deduplicated original comedy scripts via Gemini (`state/history.json` checked).
3. Synthesizes 4-character dialogue + comedy SFX + auto-ducked quirky music bed mastered to `-14 LUFS`.
4. Renders 7 vertical `1080x1920` 30fps H.264 `yuv420p` MP4s sequentially with M4 guardrails (`--concurrency=2 --gl=angle`, auto-purging `tmp/remotion-tmp/remotion-webpack-bundle-*`).
5. Runs `scripts/qa_gate.py` on every MP4 (codec, loudness, black/white/frozen frame checks) with 1 auto-retry.
6. Uploads all passed MP4s to a new GitHub Release (`batch-YYYY-MM-DD-HHMM`).
7. Appends the next 7 consecutive IST dates to `state/queue.json`, logs premises in `state/history.json`, and pushes only the state JSONs to `main`.

---

## 6. Safe Dry-Run Test (Before Going Live)

1. Go to **GitHub → Actions → Daily Publish Shorts & Reels → Run workflow**.
2. Set **`dry_run: true`** and **`platforms: both`**, then click **Run workflow**.
3. Inspect the Job Summary and logs:
   - Confirms IST date selection, Instagram pre-flight `HEAD 200 video/mp4`, and YouTube metadata readiness without uploading or modifying `state/queue.json`.
4. Once happy, the cron schedule (`30 13 * * *` UTC = **7:00 PM IST daily**) posts 1 Short + 1 Reel automatically every evening while your Mac is off, and deletes completed GitHub Releases 3 days after their final video is published.

---

## Self-Hosted Mac Runner Setup (Manual Remote Renders)

Run these one-time commands on your MacBook Air M4 to register a manual self-hosted runner for `.github/workflows/render-on-mac.yml`:

```bash
mkdir -p ~/actions-runner && cd ~/actions-runner
curl -o actions-runner-osx-arm64.tar.gz -L https://github.com/actions/runner/releases/latest/download/actions-runner-osx-arm64-2.323.0.tar.gz
tar xzf ./actions-runner-osx-arm64.tar.gz
# Grab a fresh registration token from https://github.com/iizzii/fiblets/settings/actions/runners/new
./config.sh --url https://github.com/iizzii/fiblets --token YOUR_RUNNER_TOKEN --ephemeral
```

Whenever you want to render remotely from GitHub (or another computer/phone):
1. Double-click **`Start_Fiblets_Runner.command`** on your Mac.
2. Open **GitHub → `iizzii/fiblets` → Actions → Render Batch on Mac (Self-Hosted) → Run workflow** (`count`: `1` or `7`, `upload_release`: `true` or `false`).
3. Because `--ephemeral` is set, the runner exits cleanly after completing the job (or press `Ctrl+C` to stop it).

---

## Multi-Provider LLM Keys (Failover Chain)

`scripts/generate_batch.py` automatically fails over across free/low-cost providers (`OpenRouter → Groq → Mistral → NVIDIA NIM → DeepSeek → Gemini → Ollama`) so a single `429` or quota cap never breaks your weekly batch:

1. Copy `.env.example` to `.env` (or `~/.fiblets/.env`) and add 2–3 free API keys (e.g., `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, and/or `GEMINI_API_KEY`).
2. Test every configured key and latency in 1 command:
   ```bash
   python3 scripts/generate_batch.py --test-providers
   ```
3. Run a dry-run episode generation without modifying `state/history.json`:
   ```bash
   python3 scripts/generate_batch.py --count 1 --dry-run
   ```
