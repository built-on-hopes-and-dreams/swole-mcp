#!/usr/bin/env python3
"""Download pinned food-composition archives into raw/ with SHA-256 verify."""

from __future__ import annotations

import hashlib
import html
import json
import re
import subprocess
import sys
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "raw"
SOURCES = json.loads((ROOT / "sources.json").read_text())["sources"]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def resolve_bls_url(page_url: str) -> str:
    with urllib.request.urlopen(page_url) as r:
        text = r.read().decode("utf-8", "replace")
    match = re.search(
        r'href="([^"]*BLS[^"]*4[^"]*0[^"]*2025[^"]*DE[^"]*zip[^"]*)"',
        text,
        re.I,
    )
    if not match:
        match = re.search(r'href="(&#47;assets&#47;uploads&#47;BLS[^"]+)"', text)
    if not match:
        raise SystemExit("BLS zip link not found on download page")
    path = html.unescape(match.group(1))
    if path.startswith("http"):
        return path
    return "https://blsdb.de" + path


def update_manifest(dest: Path, *, url: str, filename: str, sha: str) -> None:
    path = dest / "MANIFEST.json"
    try:
        manifest = json.loads(path.read_text())
    except FileNotFoundError:
        manifest = {"files": []}
    files = [x for x in manifest.get("files", []) if x.get("filename") != filename]
    files.append(
        {
            "filename": filename,
            "url": url,
            "sha256": sha,
            "downloadedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
    )
    manifest["files"] = sorted(files, key=lambda x: x["filename"])
    path.write_text(json.dumps(manifest, indent=2) + "\n")


def download_one(source_id: str, url: str, filename: str, expected_sha: str | None) -> None:
    dest = RAW / source_id
    dest.mkdir(parents=True, exist_ok=True)
    archive = dest / filename

    if archive.exists():
        got = sha256_file(archive)
        if expected_sha and got == expected_sha:
            print(f"[skip] {source_id}/{filename} (sha256 ok)")
            return
        if not expected_sha:
            print(f"[skip] {source_id}/{filename} (present; sha256 not pinned)")
            return
        print(f"[refresh] {source_id}/{filename} checksum mismatch")

    print(f"[get] {source_id}/{filename}", flush=True)
    partial = dest / f"{filename}.partial"
    # curl is more reliable than urllib for large gov CDN transfers.
    subprocess.check_call(
        [
            "curl",
            "-fL",
            "--retry",
            "5",
            "--retry-delay",
            "2",
            "-A",
            "swole-gpt-food-research/1.0",
            "-o",
            str(partial),
            url,
        ]
    )
    partial.replace(archive)
    for leftover in dest.glob("*.partial"):
        leftover.unlink(missing_ok=True)
    got = sha256_file(archive)
    print(f"  sha256={got}")
    if expected_sha and got != expected_sha:
        raise SystemExit(f"ERROR: expected sha256 {expected_sha}, got {got}")

    if filename.lower().endswith(".zip"):
        extracted = dest / "extracted"
        extracted.mkdir(exist_ok=True)
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(extracted)

    update_manifest(dest, url=url, filename=filename, sha=got)


def pin_sha_into_sources(source_id: str, download_id: str, sha: str) -> None:
    path = ROOT / "sources.json"
    data = json.loads(path.read_text())
    for d in data["sources"][source_id]["downloads"]:
        if d["id"] == download_id:
            d["sha256"] = sha
    path.write_text(json.dumps(data, indent=2) + "\n")


def main() -> None:
    pin = "--pin-sha" in sys.argv
    jobs = 0
    for source_id, meta in SOURCES.items():
        for d in meta["downloads"]:
            if d.get("urlResolve") == "blsdb-tokenized":
                url = resolve_bls_url(d["pageUrl"])
            else:
                url = d["url"]
            expected = d.get("sha256")
            download_one(source_id, url, d["filename"], expected)
            jobs += 1
            if pin:
                got = sha256_file(RAW / source_id / d["filename"])
                pin_sha_into_sources(source_id, d["id"], got)
    print(f"Done: {jobs} downloads under {RAW}")


if __name__ == "__main__":
    main()
