# YenDidii AI — your own coding model

Everything here uses only YenDidii's own code. No Claude outputs are used as training data.

## Files
- `../AGENTS.md` — the rulebook any coding agent reads before editing this repo
- `mine_commits.py` — turns git history into training rows (secrets scrubbed, .env / keys skipped)
- `data/train.jsonl`, `data/eval.jsonl` — generated rows (git-ignored; re-run the script to refresh)

## Step 1 — Run a local coding agent (no training needed)
1. In Terminal (this Mac has 24GB):
   - `ollama pull devstral-small-2`  — main agent model (~15GB, built for multi-file edits)
   - `ollama pull qwen2.5-coder:14b` — faster backup (~9GB) if devstral feels slow
   Close heavy apps (Simulator, Chrome) while it runs; macOS only gives the GPU part of the 24GB.
2. Install the **Cline** extension in VS Code/Cursor → provider: **Ollama** → pick that model.
3. Open the YenDidii folder. Cline will read AGENTS.md. Give it small tasks first
   ("add a loading shimmer to the notifications screen") and check with `npx tsc --noEmit`.

## Step 2 — Grow the dataset
- Commit small and often, with clear messages (`fix: …`, `feat: …`). Each commit = new training rows.
- Re-run: `python3 ai/mine_commits.py`
- Aim for 1,000+ rows from focused commits before the first serious fine-tune.

## Step 3 — Fine-tune with Unsloth Studio (localhost:8888)
1. Model: on this 24GB Mac fine-tune **Qwen2.5-Coder-7B or 14B Instruct, bnb-4bit** (not GGUF).
   Fine-tuning the 24B devstral needs a rented GPU (or the free Colab notebook Unsloth links).
2. Dataset: Local → upload `data/train.jsonl` (chat format: system / user / assistant).
3. Method: QLoRA, 1 epoch first run, defaults for everything else. Watch the loss drop.
4. Compare chat vs base model using prompts from `data/eval.jsonl`.
5. Export → GGUF → `ollama create yendidii-coder -f Modelfile` → select it in Cline.

## Step 4 — Judge it
Keep the fine-tune only if it beats the base model on the held-out eval tasks
(code type-checks, follows AGENTS.md, matches what you actually wrote).

## YenDidii Agent (lean, runs on your local model) — `ai/agent/`
Faster than Cline on this Mac: ~2K-token prompt instead of ~12K.
1. `cp ai/agent/.env.example ai/agent/.env` and fill in SUPABASE_URL + SUPABASE_SERVICE_KEY (optional, for data/report).
2. From the YenDidii folder:
   - `python3 ai/agent/yendidii_agent.py` — chat mode
   - `python3 ai/agent/yendidii_agent.py report` — daily report
   - `python3 ai/agent/yendidii_agent.py "make the host name bold in HostRow"` — one task
Every edit is shown as a diff and needs your "y". It type-checks after edits and stops after 3 failed fixes.
