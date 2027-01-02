"""Map Z-Anatomy mesh names onto taxonomy leaf ids.

The atlas is packages/shared/src/muscles/taxonomy.json. Left/right meshes
of one belly share a leaf id. Unknown or unlisted meshes are dropped.
"""

from __future__ import annotations

import json
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[2]
_TAXONOMY_PATH = _REPO_ROOT / "packages" / "shared" / "src" / "muscles" / "taxonomy.json"


def _load_taxonomy() -> dict:
    return json.loads(_TAXONOMY_PATH.read_text(encoding="utf-8"))


def _walk(nodes: list, leaves: list[dict], groups: list[dict]) -> None:
    for node in nodes:
        if not node.get("include", True):
            continue
        if node.get("kind") == "muscle":
            leaves.append(node)
            continue
        groups.append(node)
        _walk(node.get("children") or [], leaves, groups)


_DOC = _load_taxonomy()
_LEAVES: list[dict] = []
_GROUPS: list[dict] = []
_walk(_DOC["groups"], _LEAVES, _GROUPS)

SLUGS: tuple[str, ...] = tuple(leaf["id"] for leaf in _LEAVES)
# Groups cut out of the same Z-Anatomy file after the first export (add-muscles.py, ADR 0120): in muscles-added.bin only.
ADDED_GROUPS = ("hip-flexors", "neck")
BLEND_SLUGS: frozenset[str] = frozenset()

_ABS_OBLIQUE = {"abs", "obliques"}


def _group_leaf_ids(group_id: str) -> list[str]:
    found: list[str] = []

    def walk(nodes: list) -> None:
        for node in nodes:
            if not node.get("include", True):
                continue
            if node.get("kind") == "muscle":
                found.append(node["id"])
                continue
            walk(node.get("children") or [])

    def find(nodes: list) -> bool:
        for node in nodes:
            if node.get("kind") == "group" and node.get("id") == group_id:
                walk(node.get("children") or [])
                return True
            if node.get("kind") == "group" and find(node.get("children") or []):
                return True
        return False

    find(_DOC["groups"])
    return found


BLEND_SLUGS = frozenset(
    leaf for group in _ABS_OBLIQUE for leaf in _group_leaf_ids(group)
)

_MESH_TO_SLUG: dict[str, str] = {}
for leaf in _LEAVES:
    for mesh in leaf.get("meshes") or []:
        if mesh in _MESH_TO_SLUG:
            raise SystemExit(f"duplicate taxonomy mesh {mesh}")
        _MESH_TO_SLUG[mesh] = leaf["id"]


def strip_numeric_suffix(name: str) -> str:
    if len(name) > 4 and name[-4] == "." and name[-3:].isdigit():
        return name[:-4]
    return name


def slug_for(name: str) -> str | None:
    key = strip_numeric_suffix(name.strip())
    return _MESH_TO_SLUG.get(key)
