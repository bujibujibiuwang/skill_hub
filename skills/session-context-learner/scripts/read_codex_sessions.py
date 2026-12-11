#!/usr/bin/env python3
"""Read visible Codex messages from selected sessions or a scoped project history."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
from pathlib import Path
import sys


def codex_home() -> Path:
    env = os.environ.get("CODEX_HOME")
    if env:
        return Path(env).expanduser().resolve()
    return (Path.home() / ".codex").resolve()


def parse_time(value: str | None) -> dt.datetime | None:
    if not value:
        return None
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=dt.timezone.utc)


def timestamp(value: object) -> dt.datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return parse_time(value)
    except ValueError:
        return None


def session_meta(path: Path) -> dict | None:
    try:
        with path.open(encoding="utf-8") as stream:
            for line in stream:
                try:
                    row = json.loads(line)
                except (json.JSONDecodeError, UnicodeDecodeError):
                    continue
                if isinstance(row, dict) and row.get("type") == "session_meta" and isinstance(row.get("payload"), dict):
                    return row["payload"]
    except (OSError, UnicodeError):
        return None
    return None


def extract_text(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts = []
        for item in value:
            if isinstance(item, dict) and item.get("type") in {"text", "input_text", "output_text"}:
                text = item.get("text")
                if isinstance(text, str):
                    parts.append(text)
        return "\n".join(parts)
    if isinstance(value, dict):
        # Accept only explicit visible text fields; never serialize arbitrary payloads.
        for key in ("text", "content"):
            if key in value:
                return extract_text(value[key])
    return ""


def message_from_event(row: dict, line_number: int, session_id: str, originator: str) -> dict | None:
    if row.get("type") != "event_msg" or not isinstance(row.get("payload"), dict):
        return None
    payload = row["payload"]
    kind = payload.get("type")
    if kind not in {"user_message", "agent_message"}:
        return None
    content = extract_text(payload.get("message", payload.get("text", payload.get("content"))))
    if not content.strip():
        return None
    return {"session_id": session_id, "timestamp": row.get("timestamp"), "line_number": line_number,
            "role": "user" if kind == "user_message" else "assistant", "content": content,
            "originator": originator}


def visible_messages(path: Path, sid: str, originator: str) -> list[dict]:
    messages = []
    try:
        with path.open(encoding="utf-8") as stream:
            for line_number, line in enumerate(stream, 1):
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                msg = message_from_event(row, line_number, sid, originator)
                if not msg and row.get("type") == "response_item" and isinstance(row.get("payload"), dict):
                    payload = row["payload"]
                    if payload.get("type") == "message" and payload.get("role") in {"user", "assistant"}:
                        content = extract_text(payload.get("content"))
                        if content.strip():
                            msg = {"session_id": sid, "timestamp": row.get("timestamp"),
                                   "line_number": line_number, "role": payload["role"],
                                   "content": content, "originator": originator}
                if msg:
                    messages.append(msg)
    except OSError:
        return []
    return messages


def is_subagent(meta: dict) -> bool:
    source = meta.get("source")
    return (source == "subagent" or isinstance(source, dict) and "subagent" in source
            or bool(meta.get("agent_role") or meta.get("agent_path")))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-root", help="Exact session working directory")
    parser.add_argument("--since", help="ISO timestamp; inclusive")
    parser.add_argument("--until", help="ISO timestamp; exclusive")
    parser.add_argument("--session-id", action="append", default=[])
    parser.add_argument("--exclude-session-id", action="append", default=[])
    parser.add_argument("--after-line", type=int, default=0)
    parser.add_argument("--max-messages", type=int, default=0)
    parser.add_argument("--session-limit", type=int, default=0)
    parser.add_argument("--metadata-only", action="store_true")
    parser.add_argument("--current-session-id", help="Current runtime session ID; excluded from history")
    args = parser.parse_args()
    explicit = set(args.session_id)
    if not args.project_root and not explicit:
        parser.error("provide --session-id or --project-root")
    root = Path(args.project_root).expanduser().resolve(strict=True) if args.project_root else None
    project = str(root) if root is not None else None
    since, until = parse_time(args.since), parse_time(args.until)
    home = codex_home()
    excluded = set(args.exclude_session_id)
    if args.current_session_id:
        excluded.add(args.current_session_id)
    output_sessions = []
    by_id = {}
    paths = (path for directory in ("sessions", "archived_sessions")
             for path in sorted((home / directory).rglob("*.jsonl")))
    for path in paths:
        meta = session_meta(path)
        if not meta:
            continue
        sid = meta.get("id")
        cwd = meta.get("cwd")
        if not isinstance(sid, str) or not isinstance(cwd, str):
            continue
        if (explicit and sid not in explicit) or sid in excluded:
            continue
        try:
            resolved_cwd = Path(cwd).expanduser().resolve(strict=False)
        except OSError:
            continue
        if root is not None and resolved_cwd != root:
            continue
        created = timestamp(meta.get("timestamp"))
        if created and ((since and created < since) or (until and created >= until)):
            continue
        try:
            size = path.stat().st_size
        except OSError:
            continue
        previous = by_id.get(sid)
        # Prefer the larger snapshot. Active files are visited first and win ties.
        if previous is None or size > previous[3]:
            by_id[sid] = (path, meta, created, size, resolved_cwd)
    candidates = sorted(by_id.items(), key=lambda entry: (
        is_subagent(entry[1][1]),
        -(entry[1][2].timestamp() if entry[1][2] else 0), entry[0]))
    if args.session_limit:
        candidates = candidates[:args.session_limit]
    for sid, (path, meta, _, _, resolved_cwd) in candidates:
        base = {"session_id": sid, "project": str(resolved_cwd), "source": str(path),
                "session_kind": "subagent" if is_subagent(meta) else "main",
                "originator": meta.get("originator", "unknown"), "messages": [],
                "completeness": "unknown", "last_processed_line": 0,
                "duplicate_events": 0, "parse_errors": 0}
        if args.metadata_only:
            output_sessions.append(base)
            continue
        seen = set()
        seen_message_ids = set()
        messages = []
        reached_eof = False
        try:
            with path.open(encoding="utf-8") as stream:
                for line_number, line in enumerate(stream, 1):
                    base["last_processed_line"] = line_number
                    try:
                        row = json.loads(line)
                    except json.JSONDecodeError:
                        base["parse_errors"] += 1
                        continue
                    if not isinstance(row, dict):
                        base["parse_errors"] += 1
                        continue
                    msg = message_from_event(row, line_number, sid, str(base["originator"]))
                    if not msg and row.get("type") == "response_item" and isinstance(row.get("payload"), dict):
                        payload = row["payload"]
                        if payload.get("type") == "message" and payload.get("role") in {"user", "assistant"}:
                            content = extract_text(payload.get("content"))
                            if content.strip():
                                msg = {"session_id": sid, "timestamp": row.get("timestamp"),
                                       "line_number": line_number, "role": payload["role"],
                                       "content": content, "originator": str(base["originator"]),
                                       "source_event": "response_item.message"}
                    if not msg:
                        continue
                    key = (msg["role"], msg["content"], msg["timestamp"])
                    message_id = row["payload"].get("message_id") or row["payload"].get("id")
                    message_id = message_id if isinstance(message_id, str) and message_id else None
                    if key in seen or (message_id is not None and message_id in seen_message_ids):
                        base["duplicate_events"] += 1
                        continue
                    seen.add(key)
                    if message_id is not None:
                        seen_message_ids.add(message_id)
                    if line_number > args.after_line:
                        messages.append(msg)
                        if args.max_messages and len(messages) >= args.max_messages:
                            break
                else:
                    reached_eof = True
        except (OSError, UnicodeError):
            base["read_error"] = True
        base["messages"] = messages
        if base["parse_errors"] or base.get("read_error"):
            base["completeness"] = "partial"
        elif reached_eof:
            base["completeness"] = "complete"
        base["reached_eof"] = reached_eof
        base["processed_range"] = {"after_line_exclusive": args.after_line,
                                   "through_line": base["last_processed_line"],
                                   "output_message_count": len(messages)}
        output_sessions.append(base)
    result = {"codex_home": str(home), "project": project, "sessions": output_sessions}
    if explicit:
        result["unreturned_session_ids"] = sorted(explicit - {row["session_id"] for row in output_sessions})
    json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
