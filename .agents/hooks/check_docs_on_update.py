#!/usr/bin/env python3
"""
Documentation synchronization hook for Kozhikode QuickShare.

Modes:
1. Default (stdin JSON): Antigravity `Stop` lifecycle hook. Checks uncommitted
   changes via `git status --porcelain` and requests continuation once per
   code-change state if mapped docs under `docs/` were not updated.
2. `--pre-commit`: Git `pre-commit` hook. Checks staged files and exits non-zero
   when mapped code files are staged without their corresponding `docs/*.md`.
   Set `SKIP_DOC_CHECK=1` to bypass for trivial refactors.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Iterable

# Ordered (path_prefix_or_exact, [doc_paths]) rules.
DOC_RULES: list[tuple[str, list[str]]] = [
    ("backend/app/models.py", ["docs/architecture.md", "docs/business-logic.md"]),
    ("backend/app/database.py", ["docs/architecture.md"]),
    ("backend/app/main.py", ["docs/architecture.md", "docs/security.md"]),
    ("backend/app/config.py", ["docs/security.md", "docs/architecture.md"]),
    ("backend/app/auth.py", ["docs/security.md"]),
    ("backend/app/rate_limit.py", ["docs/security.md"]),
    ("backend/app/serializers.py", ["docs/privacy.md", "docs/business-logic.md"]),
    ("backend/app/schemas.py", ["docs/business-logic.md", "docs/privacy.md"]),
    ("backend/app/ws.py", ["docs/architecture.md", "docs/security.md"]),
    ("backend/app/routers/auth.py", ["docs/security.md", "docs/privacy.md"]),
    ("backend/app/routers/hubs.py", ["docs/business-logic.md"]),
    ("backend/app/routers/rides.py", ["docs/business-logic.md", "docs/privacy.md"]),
    ("backend/app/routers/chat.py", ["docs/business-logic.md", "docs/security.md", "docs/privacy.md"]),
    ("backend/seed.py", ["docs/business-logic.md"]),
    ("backend/tests/", ["docs/ai.md"]),
    ("frontend/next.config.ts", ["docs/architecture.md", "docs/security.md"]),
    ("frontend/public/manifest.webmanifest", ["docs/architecture.md"]),
    ("frontend/src/lib/auth-options.ts", ["docs/security.md"]),
    ("frontend/src/app/api/auth/", ["docs/security.md"]),
    ("frontend/src/hooks/use-ws.ts", ["docs/architecture.md", "docs/security.md"]),
    ("frontend/src/components/auth-provider.tsx", ["docs/architecture.md", "docs/security.md"]),
    ("frontend/src/lib/api.ts", ["docs/architecture.md"]),
    ("frontend/src/lib/types.ts", ["docs/architecture.md"]),
    ("frontend/src/app/page.tsx", ["docs/business-logic.md"]),
    ("frontend/src/app/rides/", ["docs/business-logic.md"]),
    ("frontend/src/app/my-rides/", ["docs/business-logic.md"]),
    ("frontend/src/app/community/", ["docs/business-logic.md"]),
    ("frontend/src/app/profile/", ["docs/privacy.md"]),
    ("render.yaml", ["docs/architecture.md", "docs/security.md"]),
    ("DEPLOYMENT.md", ["docs/architecture.md"]),
    ("AGENTS.md", ["docs/ai.md"]),
    (".agents/", ["docs/ai.md"]),
    (".githooks/", ["docs/ai.md"]),
]


def _run_git(repo_root: Path, args: list[str]) -> list[str]:
    proc = subprocess.run(
        ["git", *args],
        cwd=str(repo_root),
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return []
    return [line for line in proc.stdout.splitlines() if line.strip()]


def _changed_files_from_status(repo_root: Path) -> set[str]:
    files: set[str] = set()
    for line in _run_git(repo_root, ["status", "--porcelain", "-uall"]):
        if len(line) < 4:
            continue
        status = line[:2]
        if "D" in status:
            continue
        raw_path = line[3:].strip()
        if " -> " in raw_path:
            raw_path = raw_path.split(" -> ", 1)[1].strip()
        files.add(raw_path.strip('"'))
    return files


def _staged_files(repo_root: Path) -> set[str]:
    return set(
        _run_git(
            repo_root,
            ["diff", "--cached", "--name-only", "--diff-filter=ACMR"],
        )
    )


def _compute_missing_docs(changed: Iterable[str]) -> dict[str, list[str]]:
    changed_set = set(changed)
    missing: dict[str, list[str]] = {}
    for path in sorted(changed_set):
        for prefix, docs in DOC_RULES:
            matched = path == prefix or (prefix.endswith("/") and path.startswith(prefix))
            if not matched:
                continue
            for doc in docs:
                if doc not in changed_set:
                    missing.setdefault(doc, [])
                    if path not in missing[doc]:
                        missing[doc].append(path)
    return missing


def _state_file(payload: dict) -> Path:
    artifact_dir = payload.get("artifactDirectoryPath")
    conv_id = payload.get("conversationId") or "default"
    safe_conv = "".join(c for c in conv_id if c.isalnum() or c in "-_") or "default"
    if artifact_dir:
        scratch = Path(artifact_dir) / "scratch"
        scratch.mkdir(parents=True, exist_ok=True)
        return scratch / ".doc_sync_hook_state.json"
    return Path(f"/tmp/qst_doc_sync_{safe_conv}.json")


def _hash_sources(repo_root: Path, files: Iterable[str]) -> str:
    h = hashlib.sha256()
    for rel in sorted(set(files)):
        full = repo_root / rel
        mtime = full.stat().st_mtime_ns if full.exists() else 0
        h.update(f"{rel}:{mtime}\n".encode("utf-8"))
    return h.hexdigest()


def _already_notified(state_path: Path, state_hash: str) -> bool:
    try:
        data = json.loads(state_path.read_text(encoding="utf-8"))
        return data.get("last_notified_hash") == state_hash
    except Exception:
        return False


def _record_notified(state_path: Path, state_hash: str) -> None:
    try:
        state_path.write_text(
            json.dumps({"last_notified_hash": state_hash}),
            encoding="utf-8",
        )
    except Exception:
        pass


def _handle_stop_hook() -> int:
    raw = sys.stdin.read().strip()
    if not raw:
        print("{}")
        return 0

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        print("{}")
        return 0

    if (
        payload.get("terminationReason") != "NO_TOOL_CALL"
        or payload.get("continuationActive")
    ):
        print("{}")
        return 0

    workspace_paths = payload.get("workspacePaths") or []
    cwd_str = payload.get("cwd") or (workspace_paths[0] if workspace_paths else None)
    repo_root = (
        Path(cwd_str)
        if cwd_str
        else Path(__file__).resolve().parent.parent.parent
    )

    changed = _changed_files_from_status(repo_root)
    missing = _compute_missing_docs(changed)
    if not missing:
        print("{}")
        return 0

    all_triggering = {p for paths in missing.values() for p in paths}
    state_hash = _hash_sources(repo_root, all_triggering)
    state_path = _state_file(payload)
    if _already_notified(state_path, state_hash):
        print("{}")
        return 0

    _record_notified(state_path, state_hash)
    summary = "; ".join(
        f"{doc} (triggered by {', '.join(paths)})"
        for doc, paths in sorted(missing.items())
    )
    print(
        json.dumps(
            {
                "decision": "continue",
                "reason": (
                    "Code or config files were updated without updating the corresponding "
                    f"documentation: {summary}. Please inspect the changes and update "
                    "the affected docs (or confirm no behavioral change requires a doc edit)."
                ),
            }
        )
    )
    return 0


def _handle_pre_commit() -> int:
    if os.environ.get("SKIP_DOC_CHECK") == "1":
        return 0

    repo_root = Path(__file__).resolve().parent.parent.parent
    staged = _staged_files(repo_root)
    missing = _compute_missing_docs(staged)
    if not missing:
        return 0

    print(
        "\n[doc-sync] Staged changes affect documented areas without updating docs/:",
        file=sys.stderr,
    )
    for doc, paths in sorted(missing.items()):
        print(f"  - Update {doc} (changed: {', '.join(paths)})", file=sys.stderr)
    print(
        "\nStage the updated doc(s), or bypass for trivial refactors with:\n"
        "  SKIP_DOC_CHECK=1 git commit ...\n",
        file=sys.stderr,
    )
    return 1


def main() -> int:
    if "--pre-commit" in sys.argv[1:]:
        return _handle_pre_commit()
    return _handle_stop_hook()


if __name__ == "__main__":
    raise SystemExit(main())
