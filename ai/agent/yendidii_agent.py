#!/usr/bin/env python3
"""
YenDidii Agent — runs on YOUR local model through Ollama. No extra installs (Python standard library only).

  python3 ai/agent/yendidii_agent.py                 chat mode (type tasks, 'exit' to quit)
  python3 ai/agent/yendidii_agent.py report          daily business report
  python3 ai/agent/yendidii_agent.py "task text"     run one task

What it can do:
  - small code / UI edits: finds files, reads them, proposes exact edits, YOU approve every change,
    then it type-checks and fixes its own errors (max 3 tries, then it tells you to hand it to Claude)
  - read-only questions about your data (Supabase): bookings, orders, hosts, reports
Settings: ai/agent/.env (copy .env.example). Model: YD_MODEL (default qwen3.5:9b).
"""
import datetime, difflib, fnmatch, json, os, re, subprocess, sys, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))

def load_env():
    path = os.path.join(HERE, ".env")
    if os.path.exists(path):
        for line in open(path):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
load_env()

OLLAMA = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL = os.environ.get("YD_MODEL", "qwen3.5:9b")
CTX = int(os.environ.get("YD_CONTEXT", "16384"))      # smaller = faster on a 24GB Mac
SUPA_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPA_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "")
MAX_STEPS, MAX_FIX_TRIES = 15, 3

BLOCKED = [".env", ".env.*", "*/.env", "*/.env.*", ".mcp.json", "*/.mcp.json", "supabase/.temp/*",
           "ios/*", "android/*", "node_modules/*", ".git/*", "*.p8", "*.p12", "*.key", "*.pem", "ai/agent/.env"]
SKIP_DIRS = {"node_modules", ".git", "ios", "android", "dist", ".expo", "assets", "store"}
TABLES = {"orders", "order_items", "listings", "profiles", "meal_sessions", "meal_reservations", "cook_applications",
          "cook_sessions", "content_reports", "message_reports", "reviews", "payouts", "promo_codes",
          "promo_redemptions", "conversations"}   # read-only; messages are deliberately excluded (private)

C = {"g": "\033[32m", "r": "\033[31m", "y": "\033[33m", "b": "\033[36m", "d": "\033[2m", "x": "\033[0m"}
def say(color, text): print(f"{C[color]}{text}{C['x']}")

# ---------------------------------------------------------------- safety helpers
def safe_path(rel):
    rel = rel.strip().lstrip("./") if rel.strip().startswith("./") else rel.strip()
    full = os.path.realpath(os.path.join(REPO, rel))
    if not full.startswith(REPO + os.sep):
        raise ValueError("path is outside the YenDidii project")
    relp = os.path.relpath(full, REPO)
    if any(fnmatch.fnmatch(relp, p) for p in BLOCKED):
        raise ValueError(f"{relp} is off-limits (secrets or generated files)")
    return full, relp

def ask(question):
    try:
        return input(f"{C['y']}{question} [y/N] {C['x']}").strip().lower() in ("y", "yes")
    except EOFError:
        return False

# ---------------------------------------------------------------- tools
def t_search_code(pattern, glob="*.ts*"):
    hits = []
    try:
        rx = re.compile(pattern, re.I)
    except re.error:
        rx = re.compile(re.escape(pattern), re.I)
    for root, dirs, files in os.walk(REPO):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")]
        for f in files:
            if not fnmatch.fnmatch(f, glob):
                continue
            p = os.path.join(root, f)
            rel = os.path.relpath(p, REPO)
            if any(fnmatch.fnmatch(rel, b) for b in BLOCKED):
                continue
            try:
                for i, line in enumerate(open(p, errors="replace"), 1):
                    if rx.search(line):
                        hits.append(f"{rel}:{i}: {line.strip()[:140]}")
                        if len(hits) >= 40:
                            return "\n".join(hits) + "\n(more results cut off — search more precisely)"
            except OSError:
                pass
    return "\n".join(hits) or "no matches"

def t_list_files(directory="."):
    full, rel = safe_path(directory) if directory not in (".", "") else (REPO, ".")
    out = []
    for name in sorted(os.listdir(full)):
        if name in SKIP_DIRS or name.startswith("."):
            continue
        out.append(name + ("/" if os.path.isdir(os.path.join(full, name)) else ""))
    return "\n".join(out)

def t_read_file(path, start=1, end=400):
    full, rel = safe_path(path)
    lines = open(full, errors="replace").read().splitlines()
    start, end = max(1, int(start)), min(len(lines), int(end))
    body = "\n".join(f"{i:4}| {lines[i-1]}" for i in range(start, end + 1))
    more = f"\n(file has {len(lines)} lines; read more with start/end)" if end < len(lines) else ""
    return f"{rel} (lines {start}-{end}):\n{body}{more}"

def show_diff(rel, before, after):
    for line in difflib.unified_diff(before.splitlines(), after.splitlines(), f"a/{rel}", f"b/{rel}", lineterm="", n=2):
        color = "g" if line.startswith("+") and not line.startswith("+++") else "r" if line.startswith("-") and not line.startswith("---") else "d"
        say(color, line)

def t_edit_file(path, old_text, new_text):
    full, rel = safe_path(path)
    content = open(full).read()
    count = content.count(old_text)
    if count == 0:
        return "EDIT FAILED: old_text not found. Read the file again and copy the exact text (no line numbers)."
    if count > 1:
        return f"EDIT FAILED: old_text appears {count} times. Include more surrounding lines so it is unique."
    updated = content.replace(old_text, new_text, 1)
    print(); say("b", f"Proposed change to {rel}:"); show_diff(rel, content, updated)
    if not ask("Apply this change?"):
        return "The user REJECTED this edit. Ask what they want instead, or stop."
    open(full, "w").write(updated)
    return f"Edited {rel}. Now run typecheck."

def t_create_file(path, content):
    full, rel = safe_path(path)
    if os.path.exists(full):
        return "CREATE FAILED: file exists. Use edit_file instead."
    print(); say("b", f"Proposed NEW file {rel}:"); say("g", content[:3000])
    if not ask("Create this file?"):
        return "The user REJECTED creating this file."
    os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, "w").write(content)
    return f"Created {rel}. Now run typecheck."

def t_typecheck():
    say("d", "  running npx tsc --noEmit ...")
    try:
        r = subprocess.run(["npx", "tsc", "--noEmit"], cwd=REPO, capture_output=True, text=True, timeout=240)
    except Exception as e:
        return f"could not run typecheck: {e}"
    out = (r.stdout + r.stderr).strip()
    if r.returncode == 0:
        return "TYPECHECK PASSED"
    lines = out.splitlines()
    return "TYPECHECK FAILED:\n" + "\n".join(lines[:30]) + (f"\n(+{len(lines)-30} more lines)" if len(lines) > 30 else "")

def supabase_get(table, params):
    if not SUPA_URL or not SUPA_KEY:
        raise RuntimeError("Supabase not configured: fill SUPABASE_URL and SUPABASE_SERVICE_KEY in ai/agent/.env")
    if table not in TABLES:
        raise ValueError(f"table '{table}' not allowed. Allowed: {', '.join(sorted(TABLES))}")
    url = f"{SUPA_URL}/rest/v1/{table}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"apikey": SUPA_KEY, "Authorization": f"Bearer {SUPA_KEY}",
                                               "Prefer": "count=exact"})   # GET only = read-only
    with urllib.request.urlopen(req, timeout=30) as r:
        total = r.headers.get("Content-Range", "").split("/")[-1]
        return json.loads(r.read() or b"[]"), total

def t_db_select(table, select="*", filters=None, order=None, limit=20):
    params = {"select": select, "limit": min(int(limit), 100)}
    for k, v in (filters or {}).items():
        params[k] = v
    if order:
        params["order"] = order
    rows, total = supabase_get(table, params)
    return json.dumps({"total_matching": total, "rows": rows}, default=str)[:6000]

TOOLS = {
    "search_code": (t_search_code, "Search the YenDidii code for a word or regex. Returns file:line matches.",
                    {"pattern": "text or regex", "glob": "file pattern, default *.ts* (use *.sql for migrations)"}),
    "list_files": (t_list_files, "List a folder in the project.", {"directory": "e.g. app, components, lib"}),
    "read_file": (t_read_file, "Read a file with line numbers.", {"path": "e.g. components/HostRow.tsx",
                  "start": "first line (optional)", "end": "last line (optional)"}),
    "edit_file": (t_edit_file, "Replace exact text in a file. old_text must match the file exactly (WITHOUT line numbers) and be unique. The user approves every edit.",
                  {"path": "file path", "old_text": "exact current text", "new_text": "replacement text"}),
    "create_file": (t_create_file, "Create a new file (user approves).", {"path": "file path", "content": "full file content"}),
    "typecheck": (t_typecheck, "Run the TypeScript check. Always run after editing.", {}),
    "db_select": (t_db_select, "READ-ONLY query of the live YenDidii database (Supabase PostgREST). filters use PostgREST syntax, e.g. {\"status\":\"eq.pending\",\"created_at\":\"gte.2026-11-28\"}.",
                  {"table": "one of: " + ", ".join(sorted(TABLES)), "select": "columns, default *",
                   "filters": "object of column: operator.value", "order": "e.g. created_at.desc", "limit": "max rows (<=100)"}),
}
REQUIRED = {"search_code": ["pattern"], "read_file": ["path"], "edit_file": ["path", "old_text", "new_text"],
            "create_file": ["path", "content"], "db_select": ["table"]}

def tool_specs():
    specs = []
    for name, (_, desc, props) in TOOLS.items():
        specs.append({"type": "function", "function": {"name": name, "description": desc, "parameters": {
            "type": "object", "required": REQUIRED.get(name, []),
            "properties": {k: {"type": "object" if k == "filters" else "string", "description": v} for k, v in props.items()}}}})
    return specs

# ---------------------------------------------------------------- model
def system_prompt():
    rules = ""
    try:
        rules = open(os.path.join(REPO, "AGENTS.md")).read()
    except OSError:
        pass
    today = datetime.date.today().isoformat()
    return f"""You are the YenDidii Agent: you manage and make SMALL edits to Tommy's YenDidii app (Expo/React Native + Supabase). Today is {today}.
How to work:
- Code tasks: search_code to find the right file, read_file, then edit_file with small exact replacements, then typecheck. If typecheck fails, read the error and fix it.
- Keep changes minimal. Only touch what the task asks. Follow the project rules below.
- Data questions: use db_select (read-only). Never invent numbers; say what you queried.
- If a task is big (new screens, payments, database schema, many files) or you are stuck, STOP and say: "This one is better for Claude" with a short note of what you found.
- Reply briefly in plain English. Say which files you changed.

PROJECT RULES (AGENTS.md):
{rules}"""

def chat(messages, think_ok=[True]):
    body = {"model": MODEL, "messages": messages, "tools": tool_specs(), "stream": False,
            "options": {"num_ctx": CTX, "temperature": 0.2}}
    if think_ok[0]:
        body["think"] = False          # faster: skip long hidden reasoning
    req = urllib.request.Request(f"{OLLAMA}/api/chat", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return json.loads(r.read())["message"]
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        if think_ok[0] and "think" in detail.lower():
            think_ok[0] = False
            return chat(messages)
        raise RuntimeError(f"Ollama error {e.code}: {detail[:300]}")
    except urllib.error.URLError:
        raise RuntimeError("Can't reach Ollama. Is the Ollama app running? (menu bar llama icon)")

def run_task(task, messages):
    messages.append({"role": "user", "content": task})
    failed_checks = 0
    for _ in range(MAX_STEPS):
        say("d", "  thinking ...")
        msg = chat(messages)
        messages.append(msg)
        calls = msg.get("tool_calls") or []
        if not calls:
            print(); say("b", msg.get("content", "").strip() or "(no reply)")
            return
        for call in calls:
            fn = call["function"]["name"]
            args = call["function"].get("arguments") or {}
            if isinstance(args, str):
                try: args = json.loads(args)
                except json.JSONDecodeError: args = {}
            shown = {k: (v[:60] + "…" if isinstance(v, str) and len(v) > 60 else v) for k, v in args.items()}
            say("d", f"  → {fn} {shown}")
            try:
                result = TOOLS[fn][0](**args) if fn in TOOLS else f"unknown tool {fn}"
            except Exception as e:
                result = f"ERROR: {e}"
            if fn == "typecheck" and "FAILED" in result:
                failed_checks += 1
                if failed_checks >= MAX_FIX_TRIES:
                    say("r", f"\nTypecheck still failing after {MAX_FIX_TRIES} tries — stopping so it doesn't make things worse.")
                    say("y", "Hand this task to Claude, or undo with:  git checkout -- <file>")
                    print(result)
                    return
            messages.append({"role": "tool", "content": str(result), "tool_name": fn})
    say("y", "Reached the step limit — this task is probably too big for the local model. Try Claude.")

# ---------------------------------------------------------------- daily report (numbers computed in code, not by the model)
def daily_report():
    since = (datetime.datetime.utcnow() - datetime.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%S")
    lines = [f"YenDidii — last 24 hours (since {since} UTC)"]
    def count(table, filters):
        try:
            return supabase_get(table, {"select": "id", "limit": 1, **filters})[1]
        except Exception as e:
            return f"n/a ({str(e)[:60]})"
    try:
        orders, n = supabase_get("orders", {"select": "total,status", "created_at": f"gte.{since}", "limit": 1000})
        revenue = sum(float(o.get("total") or 0) for o in orders)
        lines.append(f"Orders: {n}   Revenue: GHS {revenue:,.2f}")
    except Exception as e:
        lines.append(f"Orders: n/a ({str(e)[:80]})")
    lines.append(f"Reservations: {count('meal_reservations', {'created_at': f'gte.{since}'})}")
    lines.append(f"New users: {count('profiles', {'created_at': f'gte.{since}'})}")
    lines.append(f"Host applications waiting: {count('cook_applications', {'status': 'eq.pending'})}")
    lines.append(f"Open content reports: {count('content_reports', {'status': 'eq.open'})}")
    report = "\n".join(lines)
    print(); say("b", report)
    return report

# ---------------------------------------------------------------- main
def main():
    args = sys.argv[1:]
    messages = [{"role": "system", "content": system_prompt()}]
    say("d", f"YenDidii Agent · model {MODEL} · project {REPO}")
    try:
        if args and args[0] == "report":
            report = daily_report()
            run_task("Here is today's YenDidii report. In 2-3 short lines, say what needs Tommy's attention (if anything). Do not call tools.\n\n" + report, messages)
        elif args:
            run_task(" ".join(args), messages)
        else:
            say("d", "Type a task (e.g. 'make the host name bold in HostRow'), 'report', or 'exit'.")
            while True:
                try:
                    task = input(f"\n{C['g']}you › {C['x']}").strip()
                except EOFError:
                    break
                if task in ("exit", "quit"):
                    break
                if task == "report":
                    daily_report(); continue
                if task:
                    run_task(task, messages)
    except KeyboardInterrupt:
        print()
    except RuntimeError as e:
        say("r", str(e))

if __name__ == "__main__":
    main()
