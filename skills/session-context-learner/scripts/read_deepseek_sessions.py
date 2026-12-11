#!/usr/bin/env python3
"""Read selected conversations from a DeepSeek Chat v3 history export."""

import argparse
import json
import os
import sys
from pathlib import Path
from zipfile import BadZipFile, ZipFile


def read_branch(session):
    rows = session.get("messages")
    if not isinstance(rows, list):
        raise ValueError("invalid messages list")
    tip = session.get("current_message_id")
    if not rows and tip in (None, 0):
        return []

    by_id = {}
    for row in rows:
        message_id = row.get("id") if isinstance(row, dict) else None
        if type(message_id) is not int or message_id in by_id:
            raise ValueError("invalid or duplicate message ID")
        by_id[message_id] = row

    branch = []
    seen = set()
    if tip is None:
        raise ValueError("missing current_message_id")
    while tip is not None:
        if type(tip) is not int or tip not in by_id or tip in seen:
            raise ValueError("missing or cyclic message in current branch")
        seen.add(tip)
        row = by_id[tip]
        branch.append(row)
        tip = row.get("parent_id")
        if "parent_id" not in row:
            raise ValueError("missing parent_id")
    return list(reversed(branch))


def read_session(document, session_id, source):
    if not isinstance(document, dict) or document.get("id") != session_id:
        raise ValueError("session ID does not match requested ID")
    branch = read_branch(document)
    messages = []
    gaps = []
    for row in branch:
        message_id = row["id"]
        role = row.get("role")
        fragment_type = {"USER": "REQUEST", "ASSISTANT": "RESPONSE"}.get(str(role))
        fragments = row.get("fragments")
        if not fragment_type or not isinstance(fragments, list):
            gaps.append(f"message {message_id}: unsupported role or fragment list")
            continue

        parts = []
        for fragment in fragments:
            if not isinstance(fragment, dict):
                gaps.append(f"message {message_id}: invalid fragment")
                continue
            kind = fragment.get("type")
            if kind == "FILE":
                gaps.append(f"message {message_id}: attachment not read")
            if kind == "PARTIAL_FILE_READ":
                gaps.append(f"message {message_id}: source reports partial file coverage")
            if kind == fragment_type:
                body = fragment.get("content")
                if isinstance(body, str):
                    parts.append(body)
                else:
                    gaps.append(f"message {message_id}: invalid text fragment")
        content = "\n".join(parts)
        if content.strip():
            messages.append({
                "role": role.lower(),
                "content": content,
                "message_id": message_id,
                "timestamp": row.get("inserted_at"),
                "status": row.get("status"),
            })
        else:
            gaps.append(f"message {message_id}: no user or assistant body")
    return {
        "platform": "deepseek",
        "session_id": session_id,
        "source": source,
        "title": document.get("title"),
        "current_message_id": document.get("current_message_id"),
        "branch_message_count": len(branch),
        "completeness": "partial" if gaps else "complete",
        "gaps": list(dict.fromkeys(gaps)),
        "messages": messages,
    }


def read_archive(source, ids, sessions, errors):
    with ZipFile(source) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        if not isinstance(manifest, dict) or manifest.get("export_format_version") != 3:
            raise ValueError("unsupported DeepSeek ZIP export version")
        for session_id in ids:
            member = f"chat_sessions/{session_id}.json"
            try:
                info = archive.getinfo(member)
            except KeyError:
                continue
            try:
                document = json.loads(archive.read(info))
                sessions.append(read_session(document, session_id, f"{source}:{member}"))
            except (BadZipFile, OSError, RuntimeError, ValueError) as error:
                errors.append({"source": str(source), "session_id": session_id, "error": str(error)})


def discover_sources(roots, ids, errors):
    exact_names = {f"{session_id}.json" for session_id in ids}
    candidates = {}
    def record_walk_error(error):
        errors.append({"source": error.filename, "error": str(error)})

    for root in roots:
        for directory, subdirs, files in os.walk(root, followlinks=False, onerror=record_walk_error):
            subdirs[:] = [name for name in subdirs if not name.startswith(".") and name != "node_modules"]
            for name in files:
                is_export = name.startswith("deepseek_data") and name.lower().endswith(".zip")
                if name not in exact_names and not is_export:
                    continue
                source = Path(directory) / name
                if source.is_symlink():
                    continue
                try:
                    candidates[source] = source.stat().st_mtime_ns
                except OSError as error:
                    errors.append({"source": str(source), "error": str(error)})
    return sorted(candidates, key=lambda source: (-candidates[source], str(source)))


def read_source(source, ids, sessions, errors):
    try:
        if source.suffix.lower() == ".zip":
            read_archive(source, ids, sessions, errors)
        elif source.suffix.lower() == ".json":
            document = json.loads(source.read_bytes())
            if not isinstance(document, dict) or not isinstance(document.get("id"), str):
                raise ValueError("expected a single exported session object with an ID")
            session_id = document["id"]
            if session_id in ids:
                try:
                    sessions.append(read_session(document, session_id, str(source)))
                except ValueError as error:
                    errors.append({"source": str(source), "session_id": session_id, "error": str(error)})
        else:
            raise ValueError("expected a ZIP or session JSON file")
    except (BadZipFile, KeyError, OSError, RuntimeError, ValueError) as error:
        errors.append({"source": str(source), "error": str(error)})

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    location = parser.add_mutually_exclusive_group()
    location.add_argument("--source", type=Path, help="read only this v3 ZIP or session JSON")
    location.add_argument("--search-root", type=Path, action="append",
                          help="search this directory instead of the workspace and Downloads")
    parser.add_argument("--session-id", required=True, action="append")
    args = parser.parse_args()
    ids = list(dict.fromkeys(args.session_id))
    if any(not sid or sid in {".", ".."} or "/" in sid or "\\" in sid for sid in ids):
        parser.error("provide raw DeepSeek session IDs")

    sessions = []
    errors = []
    roots = []
    missing_roots = []
    if args.source:
        sources = [args.source.expanduser()]
    else:
        roots = list(dict.fromkeys(root.expanduser().resolve() for root in (
            args.search_root or [Path.cwd(), Path.home() / "Downloads"]
        )))
        missing_roots = [root for root in roots if not root.is_dir()]
        roots = [root for root in roots if root not in missing_roots]
        sources = discover_sources(roots, ids, errors)

    pending = ids
    for source in sources:
        read_source(source, pending, sessions, errors)
        returned_ids = {session["session_id"] for session in sessions}
        pending = [session_id for session_id in pending if session_id not in returned_ids]
        if not pending:
            break

    json.dump({
        "platform": "deepseek",
        "source": str(sources[0]) if args.source else None,
        "search_roots": [str(root) for root in roots],
        "missing_search_roots": [str(root) for root in missing_roots],
        "candidate_count": len(sources),
        "sessions": sessions,
        "unreturned_session_ids": pending,
        "errors": errors,
    }, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return int(bool(errors and pending))


if __name__ == "__main__":
    raise SystemExit(main())
