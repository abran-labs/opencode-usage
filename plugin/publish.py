#!/usr/bin/env python3
"""Publish OpenCode usage totals to a self-hosted usage site.

Only merged model names and totals leave this machine. Counts match
`opencode stats`, which is too slow to ask for all-time totals.
Run with --print to see the payload without publishing it; --force publishes
even when the payload and target look unchanged.
"""

import hashlib
import json
import os
import re
import shlex
import sqlite3
import subprocess
import sys
import tempfile
from collections import Counter
from datetime import datetime, time, timedelta
from pathlib import Path

SETTINGS = Path(__file__).resolve().with_name("settings.json")
DB = Path.home() / ".local/share/opencode/opencode.db"
CACHE_DIR = Path.home() / ".cache/opencode-usage"
CACHE = CACHE_DIR / "usage.json"
SENT = CACHE_DIR / "sent.json"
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
SCHEMA = {
    "session_v2": {"id", "parent_id", "time_created"},
    "session_message": {"id", "session_id", "type", "time_created", "data"},
}
HOST = re.compile(r"(?:[A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9_][A-Za-z0-9._-]*")


def display_name(model_id):
    """Readable name shared by every provider, speed tier and finetune of a model."""
    model_id = model_id.rsplit("/", 1)[-1].lower()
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


def check_schema(db):
    """True when OpenCode's tables exist; an empty database is unpublished, not hostile."""
    tables = {row[0] for row in db.execute("select name from sqlite_master where type = 'table'")}
    if not tables:
        return False
    missing = [name for name in SCHEMA if name not in tables]
    if missing:
        raise sqlite3.OperationalError("unsupported OpenCode database schema: missing table " + ", ".join(missing))
    for table, columns in SCHEMA.items():
        have = {row[1] for row in db.execute(f"pragma table_info({table})")}
        lacking = sorted(columns - have)
        if lacking:
            raise sqlite3.OperationalError(f"unsupported OpenCode database schema: {table} missing " + ", ".join(lacking))
    return True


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
    if not isinstance(cache, dict) or not isinstance(cache.get("days"), dict) or not isinstance(cache.get("hours"), dict):
        cache = {"days": {}, "hours": {}}
    db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=30)
    now = datetime.now()
    today = datetime.combine(now.date(), time())
    yesterday = today - DAY
    first_ms = db.execute("select min(time_created) from session_message").fetchone()[0] if check_schema(db) else None

    if first_ms is None:
        first = today
        days, hours = {}, {}
    else:
        first = datetime.combine(datetime.fromtimestamp(first_ms / 1000).date(), time())
        # Requests are dated by their start, so leave two hours for slow ones to finish.
        # Each day is read again in full once it is over, which catches anything slower.
        days = read_buckets(db, cache["days"], first, yesterday, DAY, yesterday)
        hours = read_buckets(db, cache["hours"], yesterday, now, HOUR, now - 2 * HOUR)
    if days.keys() != cache["days"].keys() or hours.keys() != cache["hours"].keys():
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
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


def settings():
    try:
        data = json.loads(SETTINGS.read_text())
    except FileNotFoundError:
        raise SystemExit(f"{SETTINGS} is missing. Run plugin/install.sh --url URL --target TARGET.")
    except (OSError, ValueError) as exc:
        raise SystemExit(f"Cannot read {SETTINGS}: {exc}")
    if not isinstance(data, dict) or not isinstance(data.get("target"), str):
        raise SystemExit(f"{SETTINGS} needs a 'target' string.")
    return data


def parse_target(target):
    if not target or any(ord(ch) < 32 or ord(ch) == 127 for ch in target):
        raise ValueError(f"invalid target {target!r}")
    if target.startswith("/"):
        if target == "/" or target.endswith("/"):
            raise ValueError(f"target must be a file path, not a directory: {target!r}")
        return ("local", Path(target))
    if ":" not in target:
        raise ValueError(f"target must be an absolute path or [user@]host:/absolute/path: {target!r}")
    host, path = target.split(":", 1)
    if not HOST.fullmatch(host):
        raise ValueError(f"invalid SSH target {target!r}: expected [user@]host:/absolute/path")
    if not path.startswith("/") or path == "/" or path.endswith("/"):
        raise ValueError(f"remote target path must be an absolute file path: {target!r}")
    return ("ssh", host, path)


def read_sent():
    try:
        data = json.loads(SENT.read_text())
    except (OSError, ValueError):
        return {}
    if isinstance(data, dict) and data.get("version") == 1 and isinstance(data.get("destinations"), dict):
        return {str(k): str(v) for k, v in data["destinations"].items()}
    return {}


def write_sent(entries):
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = SENT.with_name(".sent.json.tmp")
    tmp.write_text(json.dumps({"version": 1, "destinations": entries}, separators=(",", ":")))
    tmp.replace(SENT)


def write_local(path, payload):
    if path.is_dir():
        raise ValueError(f"target is a directory: {path}")
    missing, parent = [], path.parent
    while not parent.exists():
        missing.append(parent)
        parent = parent.parent
    path.parent.mkdir(parents=True, exist_ok=True)
    for directory in reversed(missing):
        try:
            os.chmod(directory, 0o755)
        except OSError:
            pass
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        # The site container reads this file as another user.
        os.chmod(name, 0o644)
        os.replace(name, path)
    except BaseException:
        try:
            os.unlink(name)
        except OSError:
            pass
        raise


def write_remote(host, path, payload):
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    quote = shlex.quote
    temporary = quote(path + ".tmp")
    final = quote(path)
    subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15",
         "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
         "-o", "ControlMaster=auto", "-o", "ControlPersist=60",
         "-o", f"ControlPath={CACHE_DIR / 'ssh-%C'}",
         host, f"umask 022 && cat > {temporary} && mv {temporary} {final}"],
        input=payload, check=True, timeout=60,
    )


def main():
    args = sys.argv[1:]
    payload = json.dumps(build(), separators=(",", ":"))
    if "--print" in args:
        print(payload)
        return
    force = "--force" in args
    target = settings()["target"]
    destination = parse_target(target)
    data = payload.encode()
    digest = hashlib.sha256(data).hexdigest()
    sent = read_sent()
    if not force:
        if destination[0] == "local":
            try:
                if destination[1].read_bytes() == data:
                    if sent.get(target) != digest:
                        sent[target] = digest
                        write_sent(sent)
                    return
            except OSError:
                pass
        elif sent.get(target) == digest:
            return
    if destination[0] == "local":
        write_local(destination[1], data)
    else:
        write_remote(destination[1], destination[2], data)
    sent[target] = digest
    write_sent(sent)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError) as exc:
        sys.exit(f"publish.py: {exc}")
