#!/usr/bin/env python3
"""Check release files and optionally Git history for common credential formats."""

import argparse
import re
import subprocess
from pathlib import Path

PATTERNS = {
    "private key block": rb"-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----",
    "GitHub token": rb"\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{30,})",
    "cloud access key": rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "service token": rb"\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{20,})",
    "literal private key": rb"""(?i)(?:private[_-]?key|deployer[_-]?key|signing[_-]?key)\s*[:=]\s*["']?(?:0x)?[0-9a-f]{64}\b""",
    "literal credential": rb"""(?i)(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password)\s*[:=]\s*["'][A-Za-z0-9_+/=-]{20,}["']""",
    "RPC service key": rb"https?://[A-Za-z0-9.-]*(?:infura\.io|alchemy\.com|alchemyapi\.io)/v[0-9]+/[A-Za-z0-9_-]{20,}",
    "authenticated URL": rb"https?://[^/\s:@]+:[^/\s@]+@",
}


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args])


def inspect(label: str, content: bytes) -> int:
    if b"\0" in content:
        return 0
    count = 0
    for name, pattern in PATTERNS.items():
        for match in re.finditer(pattern, content):
            line = content.count(b"\n", 0, match.start()) + 1
            print(f"{label}:{line}: {name}")
            count += 1
    return count


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history", action="store_true", help="also scan reachable Git blobs")
    args = parser.parse_args()
    paths = git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split(b"\0")
    findings = 0
    for raw in sorted(set(paths)):
        if not raw:
            continue
        path = Path(raw.decode())
        if path.is_file() and not path.is_symlink():
            findings += inspect(str(path), path.read_bytes())
    if args.history:
        objects = git("rev-list", "--objects", "--all").splitlines()
        for entry in objects:
            oid, _, name = entry.partition(b" ")
            if git("cat-file", "-t", oid.decode()).strip() == b"blob":
                findings += inspect(f"history {oid.decode()[:12]} {name.decode(errors='replace')}", git("cat-file", "blob", oid.decode()))
    print(f"Credential pattern scan: {findings} finding(s).")
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
