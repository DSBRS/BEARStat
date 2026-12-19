#!/usr/bin/env python3
"""Stamp BEARStat's build version.

The version is the first 12 hex characters of sha256 over index.html with the
BEARSTAT_BUILD_VERSION value normalized to '' so the stamp itself never feeds
back into the hash. The same value is written into index.html and
assets/version.json — the tiny file the page checks with `cache: 'no-store'`.
assets/ is already part of the published Pages site, so no deploy change is
needed for version.json to go live with index.html.

Run this before every commit that changes index.html; tests/test-version-check.cjs
fails when the three values drift apart.

Usage:
    python scripts/stamp-build-version.py            # repo root (index.html, assets/version.json)
    python scripts/stamp-build-version.py --root DIR  # stamp another site folder
"""
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATTERN = re.compile(r"const BEARSTAT_BUILD_VERSION='[^']*'")


def root_from_args(argv):
    if '--root' in argv:
        index = argv.index('--root')
        if index + 1 >= len(argv):
            raise SystemExit('--root needs a directory')
        return pathlib.Path(argv[index + 1])
    return ROOT


def compute_version(html: str) -> str:
    normalized = PATTERN.sub("const BEARSTAT_BUILD_VERSION=''", html, count=1)
    return hashlib.sha256(normalized.encode('utf-8')).hexdigest()[:12]


def main(argv) -> int:
    root = root_from_args(argv)
    page = root / 'index.html'
    if not page.is_file():
        print(f'index.html not found under {root}', file=sys.stderr)
        return 1
    html = page.read_bytes().decode('utf-8')
    if len(PATTERN.findall(html)) != 1:
        print('BEARSTAT_BUILD_VERSION must appear exactly once in index.html', file=sys.stderr)
        return 1
    version = compute_version(html)
    stamped = PATTERN.sub(f"const BEARSTAT_BUILD_VERSION='{version}'", html, count=1)
    if stamped != html:
        page.write_bytes(stamped.encode('utf-8'))
    version_file = root / 'assets' / 'version.json'
    version_file.parent.mkdir(parents=True, exist_ok=True)
    version_file.write_bytes(
        (json.dumps({'version': version}, separators=(',', ':')) + '\n').encode('utf-8')
    )
    print(version)
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
