#!/usr/bin/env python3
"""Publish OpenCode usage totals to https://usage.example.com.

Only merged model names and totals leave this machine. Counts match
`opencode stats`, which is too slow to ask for all-time totals.
Run with --print to see the payload without publishing it.
"""

import json
import re
import sqlite3
import subprocess
import sys
from collections import Counter
from datetime import datetime, time, timedelta
from pathlib import Path

DB = Path.home() / ".local/share/opencode/opencode.db"
CACHE = Path.home() / ".cache/opencode-usage/usage.json"
SENT = CACHE.with_name("sent.json")
REMOTE = "/srv/usage/data/usage.json"
MAX_MODELS = 10
FIVE_YEARS = 5 * 365

TOKENS = " + ".join(
    f"coalesce(json_extract(m.data, '$.tokens.{k}'), 0)"
    for k in ("input", "output", "reasoning", "cache.read", "cache.write")
)
# Forked sessions copy their parent's messages; the copies predate the fork.
QUERY = f"""select json_extract(m.data, '$.model.id'), m.session_id, s.parent_id is null, count(*), sum({TOKENS})
  from session_message m join session_v2 s on s.id = m.session_id
  where m.type = 'assistant' and m.time_created >= s.time_created
    and m.time_created >= ? and m.time_created < ?
  group by 1, 2"""
HOUR, DAY = timedelta(hours=1), timedelta(days=1)


def display_name(model_id):
    """Readable name shared by every provider, speed tier and finetune of a model."""
    model_id = model_id.lower()
    # Some providers write the version as v4-1 instead of v4.1.
    flash = re.match(r"deepseek-v(\d+)[.-](\d+)-flash", model_id)
    if flash:
        return f"DeepSeek V{flash[1]}.{flash[2]} Flash"
    model_id = re.sub(r"-(ultrafast|fast)$", "", model_id)
    claude = re.match(r"claude-([a-z]+)-(\d+)-(\d+)$", model_id)
    if claude:
        return f"Claude {claude[1].title()} {claude[2]}.{claude[3]}"
    words = {"gpt": "GPT", "glm": "GLM", "deepseek": "DeepSeek", "mimo": "MiMo"}
    return " ".join(words.get(w, w.capitalize()) for w in model_id.split("-"))


def read_usage(db, start, end):
    models, sessions = {}, set()
    for model, session, is_root, requests, tokens in db.execute(QUERY, [int(t.timestamp() * 1000) for t in (start, end)]):
        total = models.setdefault(model or "unknown", [0, 0])
        total[0] += requests
        total[1] += tokens
        if is_root:
            sessions.add(session)
    return {"models": models, "sessions": sorted(sessions)}


def read_buckets(db, cached, start, end, step, final_before):
    """Usage per step. Buckets that ended before final_before are read once, then cached."""
    buckets = {}
    while start < end:
        key = start.isoformat()
        final = start + step <= final_before
        buckets[key] = cached[key] if final and key in cached else read_usage(db, start, start + step)
        start += step
    return buckets


def summarize(label, buckets):
    models, requests, sessions = Counter(), 0, set()
    for bucket in buckets:
        sessions.update(bucket["sessions"])
        for model, (count, tokens) in bucket["models"].items():
            models[display_name(model)] += tokens
            requests += count
    return {
        "label": label,
        "tokens": sum(models.values()),
        "sessions": len(sessions),
        "requests": requests,
        "models": [[n, t] for n, t in models.most_common(MAX_MODELS) if t],
    }


def build():
    try:
        cache = json.loads(CACHE.read_text())
    except (OSError, ValueError):
        cache = {"days": {}, "hours": {}}
    db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=30)
    now = datetime.now()
    today = datetime.combine(now.date(), time())
    yesterday = today - DAY
    first_ms = db.execute("select min(time_created) from session_message").fetchone()[0]
    first = datetime.combine(datetime.fromtimestamp(first_ms / 1000).date(), time())

    # Requests are dated by their start, so leave two hours for slow ones to finish.
    # Each day is read again in full once it is over, which catches anything slower.
    days = read_buckets(db, cache["days"], first, yesterday, DAY, yesterday)
    hours = read_buckets(db, cache["hours"], yesterday, now, HOUR, now - 2 * HOUR)
    if days.keys() != cache["days"].keys() or hours.keys() != cache["hours"].keys():
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        tmp = CACHE.with_suffix(".tmp")
        tmp.write_text(json.dumps({"days": days, "hours": hours}))
        tmp.replace(CACHE)

    def since(start):
        key = start.isoformat()
        return [b for buckets in (days, hours) for k, b in buckets.items() if k >= key]

    ranges = [summarize("1 day", since(now - DAY))]
    spans = [("7 days", 7), ("30 days", 30)]
    if (today - first).days >= FIVE_YEARS:
        spans.append(("5 years", FIVE_YEARS))
    ranges += [summarize(label, since(today - (count - 1) * DAY)) for label, count in spans]
    ranges.append(summarize("All time", since(first)))
    return {"ranges": ranges}


def main():
    payload = json.dumps(build(), separators=(",", ":"))
    if "--print" in sys.argv[1:]:
        print(payload)
        return
    if SENT.exists() and SENT.read_text() == payload:
        return
    subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15",
         "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
         "-o", "ControlMaster=auto", "-o", "ControlPersist=60", "-o", f"ControlPath={CACHE.with_name('ssh')}",
         "example-vps", f"cat > {REMOTE}.tmp && mv {REMOTE}.tmp {REMOTE}"],
        input=payload.encode(), check=True, timeout=60,
    )
    SENT.write_text(payload)


if __name__ == "__main__":
    main()
