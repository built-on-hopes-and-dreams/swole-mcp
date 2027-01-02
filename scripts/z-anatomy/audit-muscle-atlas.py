"""Fail the gym muscle atlas when names and anatomy disagree.

Do not guess Z-Anatomy / BodyParts3D labels. Measure the exported pick-bin
AABBs (same local space as muscles.glb), then check:

  1. Identity — taxonomy leaf ids, GLB node names, pick names, manifest keys,
     and SVG path ids are the same slugs. Filament EntitySelector matches
     node names with ``===``, so a ``.001`` suffix is a miss. The muscles of
     ADDED_GROUPS came later (add-muscles.py, ADR 0120): they are in
     muscles-added.bin and the manifest, and in nothing of the first export.
  2. Axis — Blender's glTF exporter writes +Y up. Confirm on landmarks
     (gluteus inferior to abs inferior to upper chest; pecs anterior of lats).
  3. Stacks — gym upper/mid/lower leaves of one muscle must be strictly
     superior-to-inferior on that +Y axis (TA2, not atlas part names).
  4. Pairs — other TA relations that are not a named stack (rhomboids, erectors).

A failed stack whose measured order is a permutation of the expected names can
be repaired with ``--repair``: relabel GLB / pick / SVG / manifest so the
geometry keeps its vertices and receives the gym name that matches its height.
Then point taxonomy ``meshes[]`` at those same Z-Anatomy object names so the
next Blender export does not undo the fix.

  python scripts/z-anatomy/audit-muscle-atlas.py
  python scripts/z-anatomy/audit-muscle-atlas.py --repair

TA2 traps: descending = superior/upper, transverse = middle,
ascending = inferior/lower.
https://ifaa.unifr.ch/Public/TNAEntryPage/auto/tax/EN/TAH18178%20T4%20EN.htm
Blender glTF +Y up:
https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from muscle_map import ADDED_GROUPS, BLEND_SLUGS  # noqa: E402

REPO_ROOT = SCRIPT_DIR.parents[1]
TAXONOMY_PATH = REPO_ROOT / "packages" / "shared" / "src" / "muscles" / "taxonomy.json"
DEFAULT_ASSETS = REPO_ROOT / "apps" / "mobile" / "assets" / "body"

# Gym leaves that must be superior → inferior after +Y-up export.
# Sources: IFAA TA2 (traps, pec heads via clavicular > sternocostal > abdominal).
STACKS: tuple[tuple[str, ...], ...] = (
    ("upper-chest", "mid-chest", "lower-chest"),
    ("upper-traps", "mid-traps", "lower-traps"),
)

# (superior, inferior) — not auto-repaired; a swap here needs a human look.
PAIRS: tuple[tuple[str, str, str], ...] = (
    (
        "rhomboid-minor",
        "rhomboid-major",
        "TA: rhomboid minor attaches higher (C7–T1) than major (T2–T5)",
    ),
    (
        "iliocostalis-thoracis",
        "iliocostalis-lumborum",
        "thoracic iliocostalis is superior to lumbar",
    ),
    (
        "multifidus-thoracis",
        "multifidus-lumborum",
        "thoracic multifidus is superior to lumbar",
    ),
    (
        "levator-scapulae",
        "latissimus-dorsi",
        "levator sits at the neck; lats are the mid-back sheet",
    ),
    (
        "gastrocnemius-medial",
        "soleus",
        "gastrocnemius is superficial/superior to soleus",
    ),
    (
        "gastrocnemius-lateral",
        "soleus",
        "gastrocnemius is superficial/superior to soleus",
    ),
    (
        "fibularis-longus",
        "fibularis-brevis",
        "fibularis longus origin is superior to brevis",
    ),
    ("sternocleidomastoid", "upper-chest", "it rises from the sternum and clavicle to the skull"),
    ("scalenes", "upper-chest", "from the neck's vertebrae down to the first two ribs"),
    ("deep-neck-flexors", "upper-chest", "longus capitis and colli lie on the neck's vertebrae"),
    ("splenius", "latissimus-dorsi", "from the lower neck up to the skull"),
    ("deep-neck-extensors", "latissimus-dorsi", "semispinalis and longissimus of neck and head"),
    ("psoas-major", "iliacus", "psoas starts at T12 to L5, iliacus in the pelvis"),
    ("iliacus", "vastus-medialis", "the iliac fossa is above the thigh"),
)

AXIS_INFERIOR_TO_SUPERIOR = ("gluteus-maximus", "rectus-abdominis", "upper-chest")
ANTERIOR_OF = ("rectus-abdominis", "latissimus-dorsi")

PICK_MAGIC = 0x4B43504D
GLB_MAGIC = b"glTF"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument(
        "--assets",
        type=Path,
        default=DEFAULT_ASSETS,
        help="Directory with muscles.glb, muscles-pick.bin, muscles-added.bin, SVGs, manifest.json",
    )
    parser.add_argument(
        "--taxonomy",
        type=Path,
        default=TAXONOMY_PATH,
    )
    parser.add_argument(
        "--repair",
        action="store_true",
        help="Relabel exported assets and taxonomy meshes[] for permuted stacks",
    )
    return parser.parse_args()


def walk_leaves(nodes: list) -> list[dict]:
    leaves: list[dict] = []
    for node in nodes:
        if not node.get("include", True):
            continue
        if node.get("kind") == "muscle":
            leaves.append(node)
            continue
        leaves.extend(walk_leaves(node.get("children") or []))
    return leaves


def added_slugs(doc: dict) -> set[str]:
    return {leaf["id"] for leaf in walk_leaves([g for g in doc["groups"] if g["id"] in ADDED_GROUPS])}


def load_taxonomy(path: Path) -> tuple[dict, list[dict]]:
    doc = json.loads(path.read_text(encoding="utf-8"))
    return doc, walk_leaves(doc["groups"])


def parse_pick_bin(path: Path) -> dict[str, dict[str, tuple[float, float, float]]]:
    data = path.read_bytes()
    magic, version, count = struct.unpack_from("<IHH", data, 0)
    if magic != PICK_MAGIC:
        raise SystemExit(f"{path} is not MPCK")
    if version != 1:
        raise SystemExit(f"{path} pick version {version}")
    offset = 8
    out: dict[str, dict[str, tuple[float, float, float]]] = {}
    for _ in range(count):
        name_len = data[offset]
        offset += 1
        name = data[offset : offset + name_len].decode("ascii")
        offset += name_len
        minx, miny, minz, maxx, maxy, maxz = struct.unpack_from("<6f", data, offset)
        offset += 24
        vert_count = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        positions = data[offset : offset + vert_count * 6]
        offset += vert_count * 6
        face_count = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        indices = data[offset : offset + face_count * 6]
        offset += face_count * 6
        mins = (minx, miny, minz)
        maxs = (maxx, maxy, maxz)
        out[name] = {
            "min": mins,
            "max": maxs,
            "center": (
                (minx + maxx) * 0.5,
                (miny + maxy) * 0.5,
                (minz + maxz) * 0.5,
            ),
            "payload_tail": positions + struct.pack("<I", face_count) + indices,
            "vert_count": vert_count,
        }
    return out


def write_pick_bin(path: Path, slugs: list[str], atlas: dict[str, dict]) -> None:
    chunks = [b"MPCK", struct.pack("<HH", 1, len(slugs))]
    for slug in slugs:
        row = atlas[slug]
        name = slug.encode("ascii")
        chunks.append(struct.pack("<B", len(name)))
        chunks.append(name)
        chunks.append(struct.pack("<6f", *row["min"], *row["max"]))
        chunks.append(struct.pack("<I", row["vert_count"]))
        chunks.append(row["payload_tail"])
    path.write_bytes(b"".join(chunks))


def read_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != GLB_MAGIC or version != 2:
        raise SystemExit(f"{path} is not glTF 2 GLB")
    offset = 12
    doc: dict | None = None
    bin_chunk = b""
    while offset < length:
        chunk_len, chunk_type = struct.unpack_from("<I4s", data, offset)
        offset += 8
        payload = data[offset : offset + chunk_len]
        offset += chunk_len
        if chunk_type == b"JSON":
            doc = json.loads(payload)
        elif chunk_type == b"BIN\x00":
            bin_chunk = payload
    if doc is None:
        raise SystemExit(f"{path} has no JSON chunk")
    return doc, bin_chunk


def write_glb(path: Path, doc: dict, bin_chunk: bytes) -> None:
    json_bytes = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode(
        "utf-8"
    )
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    bin_bytes = bin_chunk + b"\x00" * ((4 - len(bin_chunk) % 4) % 4)
    chunks = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    chunks += struct.pack("<I4s", len(bin_bytes), b"BIN\x00") + bin_bytes
    header = struct.pack("<4sII", GLB_MAGIC, 2, 12 + len(chunks))
    path.write_bytes(header + chunks)


def glb_node_names(doc: dict) -> list[str]:
    return [node.get("name") or "" for node in doc.get("nodes") or []]


def remap_exported_name(name: str, mapping: dict[str, str]) -> str:
    if name in mapping:
        return mapping[name]
    for old, new in mapping.items():
        if name.startswith(old + "."):
            return new + name[len(old) :]
    return name


def apply_mapping_to_glb(doc: dict, mapping: dict[str, str]) -> None:
    for node in doc.get("nodes") or []:
        name = node.get("name")
        if isinstance(name, str):
            node["name"] = remap_exported_name(name, mapping)
    for mesh in doc.get("meshes") or []:
        name = mesh.get("name")
        if isinstance(name, str):
            mesh["name"] = remap_exported_name(name, mapping)
    for material in doc.get("materials") or []:
        name = material.get("name")
        if isinstance(name, str):
            material["name"] = remap_exported_name(name, mapping)


def permute_dict(source: dict, mapping: dict[str, str]) -> dict:
    moved = {mapping.get(key, key): value for key, value in source.items()}
    return moved


def svg_path_ids(path: Path) -> set[str]:
    text = path.read_text(encoding="utf-8")
    ids: set[str] = set()
    token = 'id="'
    start = 0
    while True:
        i = text.find(token, start)
        if i < 0:
            break
        j = text.find('"', i + len(token))
        ids.add(text[i + len(token) : j])
        start = j + 1
    return ids


def remap_svg_ids(path: Path, mapping: dict[str, str]) -> None:
    text = path.read_text(encoding="utf-8")
    temps = {old: f"__audit_tmp_{i}__" for i, old in enumerate(mapping)}
    for old, tmp in temps.items():
        text = text.replace(f'id="{old}"', f'id="{tmp}"')
    for old, new in mapping.items():
        text = text.replace(f'id="{temps[old]}"', f'id="{new}"')
    path.write_text(text, encoding="utf-8")


def update_taxonomy_meshes(
    doc: dict, mapping: dict[str, str]
) -> None:
    leaves = walk_leaves(doc["groups"])
    by_id = {leaf["id"]: leaf for leaf in leaves}
    old_meshes = {leaf_id: list(leaf["meshes"]) for leaf_id, leaf in by_id.items()}
    for old_id, new_id in mapping.items():
        by_id[new_id]["meshes"] = old_meshes[old_id]
        by_id[new_id]["notes"] = (
            "meshes[] are the Z-Anatomy object names at this gym leaf after "
            "AABB +Y audit; they may not match the TA2 name in zAnatomy."
        )


def dump_taxonomy(path: Path, doc: dict) -> None:
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def y_center(atlas: dict[str, dict], slug: str) -> float:
    return atlas[slug]["center"][1]


def z_center(atlas: dict[str, dict], slug: str) -> float:
    return atlas[slug]["center"][2]


def stack_permutation(
    expected: tuple[str, ...], atlas: dict[str, dict]
) -> dict[str, str] | None:
    measured = tuple(sorted(expected, key=lambda slug: y_center(atlas, slug), reverse=True))
    if measured == expected:
        return None
    if sorted(measured) != sorted(expected):
        return None
    # currently_named → should_be_named (geometry keeps vertices)
    return {current: expected[i] for i, current in enumerate(measured)}


def collect_failures(
    slugs: list[str],
    glb_names: list[str],
    manifest_slugs: dict,
    taxonomy_meshes: dict[str, list[str]],
    svg_ids: dict[str, set[str]],
    first: dict[str, dict],
    added: dict[str, dict],
    added_set: set[str],
) -> tuple[list[str], dict[str, str]]:
    errors: list[str] = []
    repair_map: dict[str, str] = {}

    atlas = {**first, **added}
    slug_set = set(slugs)
    first_set = slug_set - added_set
    if len(slugs) != len(slug_set):
        errors.append("taxonomy leaf ids are not unique")

    for what, names, wanted in (
        ("pick bin slugs", set(first), first_set),
        ("added bin slugs", set(added), added_set),
        ("GLB node names", set(glb_names), first_set),
    ):
        if names != wanted:
            errors.append(
                f"{what} != taxonomy: "
                f"extra={sorted(names - wanted)} missing={sorted(wanted - names)}"
            )
    dotted = [name for name in glb_names if "." in name]
    if dotted:
        errors.append(
            "GLB node names have suffixes; Filament byName is exact: " + ", ".join(dotted)
        )

    man_set = set(manifest_slugs)
    if man_set != slug_set:
        errors.append(
            "manifest slugs != taxonomy: "
            f"extra={sorted(man_set - slug_set)} missing={sorted(slug_set - man_set)}"
        )

    for slug in slugs:
        listed = list(manifest_slugs.get(slug) or [])
        wanted = taxonomy_meshes.get(slug) or []
        if sorted(listed) != sorted(wanted):
            errors.append(
                f"{slug}: manifest meshes {listed} != taxonomy meshes {wanted}"
            )

    for svg_name, ids in svg_ids.items():
        missing = first_set - ids
        extra = ids - first_set
        if missing:
            errors.append(f"{svg_name} missing path ids: {sorted(missing)}")
        if extra:
            errors.append(f"{svg_name} extra path ids: {sorted(extra)}")

    for slug in slugs:
        row = atlas.get(slug)
        if row is None:
            continue
        span = tuple(row["max"][i] - row["min"][i] for i in range(3))
        if min(span) < 0 or max(span) < 1e-8:
            errors.append(f"{slug} has empty AABB span={span}")

    prefixes = [
        a
        for a in slugs
        if any(b != a and b.startswith(a + "-") for b in slugs)
    ]
    if prefixes:
        # Filament EntitySelector uses exact ===, so this is a note not a highlight bug.
        print(
            "note: slug is a prefix of another slug "
            f"(ok for exact byName): {prefixes}",
            file=sys.stderr,
        )

    ys = [y_center(atlas, slug) for slug in AXIS_INFERIOR_TO_SUPERIOR]
    if not (ys[0] < ys[1] < ys[2]):
        errors.append(
            "+Y is not superior: expected "
            f"{AXIS_INFERIOR_TO_SUPERIOR} increasing Y, got {ys}"
        )

    anterior, posterior = ANTERIOR_OF
    if z_center(atlas, anterior) <= z_center(atlas, posterior):
        errors.append(
            "+Z is not anterior: "
            f"{anterior} z={z_center(atlas, anterior):.4f} "
            f"should be > {posterior} z={z_center(atlas, posterior):.4f}"
        )

    for expected in STACKS:
        perm = stack_permutation(expected, atlas)
        if perm is None:
            continue
        measured = tuple(
            sorted(expected, key=lambda slug: y_center(atlas, slug), reverse=True)
        )
        errors.append(
            f"stack {list(expected)} is not superior→inferior; "
            f"measured {list(measured)} Y="
            + ", ".join(f"{y_center(atlas, s):.3f}" for s in measured)
        )
        overlap = set(perm) & set(repair_map)
        if overlap:
            errors.append(f"conflicting repairs for {sorted(overlap)}")
        else:
            repair_map.update({old: new for old, new in perm.items() if old != new})

    for superior, inferior, reason in PAIRS:
        if y_center(atlas, superior) <= y_center(atlas, inferior):
            errors.append(
                f"{superior} (Y={y_center(atlas, superior):.3f}) should be superior to "
                f"{inferior} (Y={y_center(atlas, inferior):.3f}): {reason}"
            )

    return errors, repair_map


def glb_alpha_mode_errors(doc: dict) -> list[str]:
    # Only abs/obliques are glTF BLEND. Fade on every leaf X-rays overlapping meshes.
    # https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#_material_alphamode
    errors: list[str] = []
    for material in doc.get("materials") or []:
        name = str(material.get("name") or "?")
        mode = material.get("alphaMode") or "OPAQUE"
        if name in BLEND_SLUGS:
            if mode != "BLEND":
                errors.append(f"{name} must use alphaMode BLEND, got {mode}")
        elif mode != "OPAQUE":
            errors.append(f"{name} must use alphaMode OPAQUE, got {mode}")
    return errors


def restore_glb_alpha_modes(doc: dict) -> bool:
    changed = False
    for material in doc.get("materials") or []:
        name = str(material.get("name") or "")
        if name in BLEND_SLUGS:
            if material.get("alphaMode") != "BLEND":
                material["alphaMode"] = "BLEND"
                changed = True
            continue
        if "alphaMode" in material:
            del material["alphaMode"]
            changed = True
    return changed


def main() -> int:
    args = parse_args()
    assets: Path = args.assets
    glb_path = assets / "muscles.glb"
    pick_path = assets / "muscles-pick.bin"
    manifest_path = assets / "manifest.json"
    front_svg = assets / "muscles-front.svg"
    back_svg = assets / "muscles-back.svg"

    taxonomy_doc, leaves = load_taxonomy(args.taxonomy)
    slugs = [leaf["id"] for leaf in leaves]
    taxonomy_meshes = {leaf["id"]: list(leaf["meshes"]) for leaf in leaves}

    first = parse_pick_bin(pick_path)
    added = parse_pick_bin(assets / "muscles-added.bin")
    glb_doc, glb_bin = read_glb(glb_path)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    svg_ids = {
        front_svg.name: svg_path_ids(front_svg),
        back_svg.name: svg_path_ids(back_svg),
    }

    errors, repair_map = collect_failures(
        slugs,
        glb_node_names(glb_doc),
        manifest.get("slugs") or {},
        taxonomy_meshes,
        svg_ids,
        first,
        added,
        added_slugs(taxonomy_doc),
    )
    errors.extend(glb_alpha_mode_errors(glb_doc))

    if not errors:
        print(f"ok: {len(slugs)} leaves, stacks and landmarks match +Y superior")
        return 0

    for err in errors:
        print(f"FAIL: {err}", file=sys.stderr)

    if not args.repair:
        if repair_map:
            print(
                "measurable permutation (old exported name → gym name): "
                + json.dumps(repair_map, sort_keys=True),
                file=sys.stderr,
            )
            print("re-run with --repair to relabel assets + taxonomy meshes[]", file=sys.stderr)
        return 1

    blend_fixed = restore_glb_alpha_modes(glb_doc)
    if not repair_map and not blend_fixed:
        print("nothing to repair automatically (failures are not a stack permutation)", file=sys.stderr)
        return 1

    if repair_map:
        print("repair mapping (exported name → gym name):", json.dumps(repair_map, sort_keys=True))
        apply_mapping_to_glb(glb_doc, repair_map)
    if repair_map or blend_fixed:
        write_glb(glb_path, glb_doc, glb_bin)
    if blend_fixed:
        print("restored GLB alphaMode: BLEND only on abs/obliques")

    if repair_map:
        remapped = permute_dict(first, repair_map)
        write_pick_bin(pick_path, [slug for slug in slugs if slug in remapped], remapped)

        remap_svg_ids(front_svg, repair_map)
        remap_svg_ids(back_svg, repair_map)

        manifest["slugs"] = permute_dict(manifest["slugs"], repair_map)
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

        update_taxonomy_meshes(taxonomy_doc, repair_map)
        dump_taxonomy(args.taxonomy, taxonomy_doc)

    first = parse_pick_bin(pick_path)
    glb_doc, _ = read_glb(glb_path)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    _, leaves = load_taxonomy(args.taxonomy)
    slugs = [leaf["id"] for leaf in leaves]
    taxonomy_meshes = {leaf["id"]: list(leaf["meshes"]) for leaf in leaves}
    errors, leftover = collect_failures(
        slugs,
        glb_node_names(glb_doc),
        manifest.get("slugs") or {},
        taxonomy_meshes,
        {
            front_svg.name: svg_path_ids(front_svg),
            back_svg.name: svg_path_ids(back_svg),
        },
        first,
        added,
        added_slugs(taxonomy_doc),
    )
    errors.extend(glb_alpha_mode_errors(glb_doc))
    if errors or leftover:
        for err in errors:
            print(f"FAIL after repair: {err}", file=sys.stderr)
        return 1
    print(f"repaired and verified: {len(slugs)} leaves")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
