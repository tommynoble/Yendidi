#!/usr/bin/env python3
"""
Turn YenDidii's git history into fine-tuning rows (JSONL, chat format) — using only Tommy's own code.

Each row:  system = AGENTS.md conventions
           user   = commit message + the files as they were BEFORE the change
           assistant = the unified diff Tommy actually wrote

Big commits are split per file so one 5,000-line commit becomes several usable rows.
Secrets are scrubbed and sensitive files are skipped entirely.

Usage:  python3 ai/mine_commits.py            (run from the repo root)
Output: ai/data/train.jsonl, ai/data/eval.jsonl, ai/data/stats.txt
"""
import json, os, re, subprocess, random

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "ai", "data")
MAX_DIFF_LINES = 400        # skip per-file diffs bigger than this (too big to learn from)
MAX_CONTEXT_CHARS = 12000   # cap "before" file content per row
EVAL_SHARE = 0.1            # hold back ~10% of rows to test the model on
CODE_EXT = (".ts", ".tsx", ".js", ".jsx", ".sql", ".json", ".css", ".mjs")

SKIP_PATTERNS = [
    r"(^|/)\.env", r"\.mcp\.json$", r"supabase/\.temp/", r"(^|/)node_modules/",
    r"^ios/", r"^android/", r"package-lock\.json$", r"(^|/)dist/", r"\.(png|jpe?g|gif|mp4|mov|ttf|otf)$",
    r"(^|/)jq$", r"\.p8$|\.p12$|\.key$|\.pem$|\.jks$",
]
SECRET_PATTERNS = [
    (r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", "<JWT_REDACTED>"),
    (r"sk_(live|test)_[A-Za-z0-9]+", "<PAYSTACK_SECRET_REDACTED>"),
    (r"pk_(live|test)_[A-Za-z0-9]+", "<PAYSTACK_PUBLIC_REDACTED>"),
    (r"https://[a-z0-9]{15,}\.supabase\.co", "https://<PROJECT>.supabase.co"),
    (r"sbp_[A-Za-z0-9]+", "<SUPABASE_TOKEN_REDACTED>"),
    (r"(?i)(api[_-]?key|secret|token|password)(\s*[:=]\s*)['\"][^'\"]{8,}['\"]", r"\1\2'<REDACTED>'"),
    (r"https://[a-z0-9]+@[a-z0-9.]+sentry\.io/\d+", "<SENTRY_DSN_REDACTED>"),
]

def git(*args):
    return subprocess.run(["git", "-C", REPO, *args], capture_output=True, text=True, errors="replace").stdout

def skip(path):
    return any(re.search(p, path) for p in SKIP_PATTERNS) or not path.endswith(CODE_EXT)

def scrub(text):
    for pat, rep in SECRET_PATTERNS:
        text = re.sub(pat, rep, text)
    return text

def system_prompt():
    try:
        with open(os.path.join(REPO, "AGENTS.md")) as f:
            return "You are the YenDidii coding agent. Reply with a unified diff only.\n\n" + f.read()
    except FileNotFoundError:
        return "You are the YenDidii coding agent. Reply with a unified diff only."

def main():
    os.makedirs(OUT, exist_ok=True)
    sysmsg = system_prompt()
    rows, skipped = [], {"sensitive/non-code": 0, "too big": 0, "first commit": 0}
    commits = git("log", "--reverse", "--format=%H%x1f%s%x1f%b%x1e").split("\x1e")
    for c in commits:
        c = c.strip()
        if not c:
            continue
        sha, subject, body = (c.split("\x1f") + ["", ""])[:3]
        parent = git("rev-parse", "--verify", "--quiet", f"{sha}^").strip()
        if not parent:
            skipped["first commit"] += 1
            continue
        files = [f for f in git("diff", "--name-only", parent, sha).splitlines() if f]
        message = (subject + ("\n\n" + body.strip() if body.strip() else "")).strip()
        for path in files:
            if skip(path):
                skipped["sensitive/non-code"] += 1
                continue
            diff = git("diff", "--unified=3", parent, sha, "--", path)
            if not diff or len(diff.splitlines()) > MAX_DIFF_LINES:
                skipped["too big"] += 1
                continue
            before = git("show", f"{parent}:{path}") or "(new file)"
            if len(before) > MAX_CONTEXT_CHARS:
                before = before[:MAX_CONTEXT_CHARS] + "\n... (truncated)"
            task = message if len(files) == 1 else f"{message}\n\n(Part of a larger change — only edit {path}.)"
            user = f"Task: {task}\n\nFile: {path}\n```\n{before}\n```"
            rows.append({"commit": sha[:7], "file": path, "messages": [
                {"role": "system", "content": sysmsg},
                {"role": "user", "content": scrub(user)},
                {"role": "assistant", "content": scrub(diff)},
            ]})
    # Hold out whole commits for eval so the model is tested on changes it never saw.
    random.seed(7)
    shas = sorted({r["commit"] for r in rows})
    eval_shas = set(random.sample(shas, max(1, int(len(shas) * EVAL_SHARE)))) if shas else set()
    train = [r for r in rows if r["commit"] not in eval_shas]
    evals = [r for r in rows if r["commit"] in eval_shas]
    for name, data in (("train.jsonl", train), ("eval.jsonl", evals)):
        with open(os.path.join(OUT, name), "w") as f:
            for r in data:
                f.write(json.dumps({"messages": r["messages"], "meta": {"commit": r["commit"], "file": r["file"]}}) + "\n")
    stats = (f"commits scanned: {len([c for c in commits if c.strip()])}\n"
             f"rows: {len(rows)}  (train {len(train)}, eval {len(evals)} from {len(eval_shas)} held-out commits)\n"
             f"skipped: {skipped}\n")
    with open(os.path.join(OUT, "stats.txt"), "w") as f:
        f.write(stats)
    print(stats)

if __name__ == "__main__":
    main()
