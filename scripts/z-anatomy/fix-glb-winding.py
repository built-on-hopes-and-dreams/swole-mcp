"""Flip inverted half-body winding in the exported gym muscles GLB.

Z-Anatomy mirrors one side with a negative-scale transform. The Blender export
merge used to bake that transform without reversing faces, so one sagittal half
draws inside-out under back-face culling (see export-muscles.py).

When Startup.blend + Blender are available, re-export with the fixed exporter
instead. This script repairs an already-exported muscles.glb:

  1. Decode the GLB, flip the inverted sagittal half, rewrite an uncompressed GLB
  2. Re-compress with @gltf-transform/cli draco (DracoPy alone bloats normals)

  uv run --with trimesh --with DracoPy --with numpy --with scipy \\
    scripts/z-anatomy/fix-glb-winding.py \\
    --glb apps/mobile/assets/body/muscles.glb --write-svg
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import trimesh

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from muscle_map import BLEND_SLUGS  # noqa: E402

# Keep in lockstep with export-muscles.py / app MUSCLE_MAP_3D_ALPHA.
MUSCLE_ALPHA = 0.4
BASE_COLOR = (0.42, 0.42, 0.45)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", type=Path, required=True)
    parser.add_argument(
        "--side",
        choices=("auto", "x-pos", "x-neg"),
        default="auto",
        help="Which centroid.x half to flip. auto picks the inverted half.",
    )
    parser.add_argument(
        "--write-svg",
        action="store_true",
        help="Also rewrite muscles-front.svg / muscles-back.svg beside the GLB.",
    )
    parser.add_argument(
        "--source",
        type=Path,
        default=None,
        help="Optional source GLB (default: --glb, or /tmp/muscles.glb.bak if present).",
    )
    return parser.parse_args()


def face_centroids_normals(vertices: np.ndarray, faces: np.ndarray):
    tris = vertices[faces]
    centroids = tris.mean(axis=1)
    normals = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1)[:, None], 1e-12)
    return centroids, normals


def _first_hit_front_frac(
    vertices: np.ndarray,
    faces: np.ndarray,
    origins: np.ndarray,
    directions: np.ndarray,
) -> float:
    tris = vertices[faces]
    v0, v1, v2 = tris[:, 0], tris[:, 1], tris[:, 2]
    e1 = v1 - v0
    e2 = v2 - v0
    facing: list[float] = []
    for origin, direction in zip(origins, directions):
        pvec = np.cross(direction, e2)
        det = (e1 * pvec).sum(axis=1)
        good = np.abs(det) > 1e-8
        inv = np.zeros_like(det)
        inv[good] = 1.0 / det[good]
        tvec = origin - v0
        u = (tvec * pvec).sum(axis=1) * inv
        qvec = np.cross(tvec, e1)
        v = (direction * qvec).sum(axis=1) * inv
        t = (e2 * qvec).sum(axis=1) * inv
        hit = good & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-6)
        if not np.any(hit):
            continue
        index = int(np.argmin(np.where(hit, t, np.inf)))
        normal = np.cross(e1[index], e2[index])
        normal /= np.linalg.norm(normal) + 1e-12
        facing.append(float(np.dot(normal, direction) < 0))
    if not facing:
        return 1.0
    return float(np.mean(facing))


def front_hit_fraction(vertices: np.ndarray, faces: np.ndarray, x_sign: float) -> float:
    """Fraction of front-camera first hits on this x half that are front-facing.

    glTF/Filament front camera sits on +Z looking toward -Z.
    """
    ys = np.linspace(-0.6, 0.7, 12)
    xs = np.linspace(-0.2, 0.2, 11)
    origins = np.array(
        [[x, y, 1.0] for x in xs for y in ys if x * x_sign >= 0],
        dtype=np.float64,
    )
    directions = np.tile(np.array([0.0, 0.0, -1.0]), (len(origins), 1))
    return _first_hit_front_frac(vertices, faces, origins, directions)


def flip_half(
    vertices: np.ndarray,
    faces: np.ndarray,
    normals: np.ndarray | None,
    side: str,
) -> tuple[np.ndarray, np.ndarray | None, int]:
    centroids, _ = face_centroids_normals(vertices, faces)
    mask = centroids[:, 0] >= 0 if side == "x-pos" else centroids[:, 0] < 0
    faces = faces.copy()
    faces[mask] = faces[mask][:, ::-1]
    if normals is not None and len(normals) == len(vertices):
        normals = normals.copy()
        flipped_verts = np.unique(faces[mask].ravel())
        kept_verts = (
            np.unique(faces[~mask].ravel()) if np.any(~mask) else np.array([], dtype=int)
        )
        only_flipped = np.setdiff1d(flipped_verts, kept_verts, assume_unique=False)
        normals[only_flipped] *= -1.0
    return faces, normals, int(mask.sum())


def node_slug(name: str) -> str:
    # trimesh may expose mesh names like "chest.001"; Filament selects by slug.
    if len(name) > 4 and name[-4] == "." and name[-3:].isdigit():
        return name[:-4]
    return name


def load_meshes(glb: Path):
    with glb.open("rb") as handle:
        scene = trimesh.load(handle, force="scene", process=False, file_type="glb")
    if not isinstance(scene, trimesh.Scene):
        raise SystemExit("expected a glTF scene")
    meshes: list[tuple[str, np.ndarray, np.ndarray, np.ndarray | None]] = []
    for node_name in scene.graph.nodes_geometry:
        geom_name = scene.graph.get(node_name)[1]
        mesh = scene.geometry[geom_name]
        slug = node_slug(str(node_name))
        vertices = np.asarray(mesh.vertices, dtype=np.float64)
        faces = np.asarray(mesh.faces, dtype=np.uint32)
        normals = None
        if hasattr(mesh, "vertex_normals") and mesh.vertex_normals is not None:
            normals = np.asarray(mesh.vertex_normals, dtype=np.float64)
        meshes.append((slug, vertices, faces, normals))
    return meshes


def material_dict(name: str) -> dict:
    blend = name in BLEND_SLUGS
    alpha = MUSCLE_ALPHA if blend else 1.0
    out = {
        "name": name,
        "pbrMetallicRoughness": {
            "baseColorFactor": [BASE_COLOR[0], BASE_COLOR[1], BASE_COLOR[2], alpha],
            "metallicFactor": 0.0,
            "roughnessFactor": 0.55,
        },
        "doubleSided": False,
    }
    if blend:
        out["alphaMode"] = "BLEND"
    return out


def build_uncompressed_glb(
    meshes: list[tuple[str, np.ndarray, np.ndarray, np.ndarray | None]],
) -> bytes:
    buffer = bytearray()
    buffer_views: list[dict] = []
    accessors: list[dict] = []
    materials: list[dict] = []
    gltf_meshes: list[dict] = []
    nodes: list[dict] = []

    def align4() -> None:
        while len(buffer) % 4:
            buffer.append(0)

    def append_array(arr: np.ndarray, ctype: int, typ: str) -> int:
        align4()
        offset = len(buffer)
        if ctype == 5126:
            data = arr.astype(np.float32).tobytes()
        else:
            data = arr.astype(np.uint32).tobytes()
        buffer.extend(data)
        view = len(buffer_views)
        buffer_views.append(
            {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        )
        acc = len(accessors)
        entry: dict = {
            "bufferView": view,
            "componentType": ctype,
            "count": len(arr) if arr.ndim == 1 else len(arr),
            "type": typ,
        }
        if typ == "VEC3":
            entry["min"] = [float(x) for x in arr.min(axis=0)]
            entry["max"] = [float(x) for x in arr.max(axis=0)]
        accessors.append(entry)
        return acc

    for name, vertices, faces, normals in meshes:
        materials.append(material_dict(name))
        attributes = {"POSITION": append_array(vertices, 5126, "VEC3")}
        if normals is not None:
            unit = normals / np.maximum(
                np.linalg.norm(normals, axis=1)[:, None], 1e-12
            )
            attributes["NORMAL"] = append_array(unit, 5126, "VEC3")
        indices = append_array(faces.reshape(-1), 5125, "SCALAR")
        mesh_index = len(gltf_meshes)
        gltf_meshes.append(
            {
                "name": name,
                "primitives": [
                    {
                        "attributes": attributes,
                        "indices": indices,
                        "material": mesh_index,
                        "mode": 4,
                    }
                ],
            }
        )
        nodes.append({"name": name, "mesh": mesh_index})

    bin_blob = bytes(buffer)
    while len(bin_blob) % 4:
        bin_blob += b"\x00"
    gltf = {
        "asset": {"version": "2.0", "generator": "swole-gpt fix-glb-winding"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": gltf_meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_blob)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_bytes += b" " * ((4 - (len(json_bytes) % 4)) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
    out = bytearray()
    out += struct.pack("<3I", 0x46546C67, 2, total)
    out += struct.pack("<2I", len(json_bytes), 0x4E4F534A)
    out += json_bytes
    out += struct.pack("<2I", len(bin_blob), 0x004E4942)
    out += bin_blob
    return bytes(out)


def compress_with_gltf_transform(raw_glb: Path, out_glb: Path) -> None:
    cmd = [
        "npx",
        "--yes",
        "@gltf-transform/cli@4.1.1",
        "draco",
        str(raw_glb),
        str(out_glb),
        "--encode-speed",
        "5",
        "--decode-speed",
        "5",
        "--quantize-position",
        "14",
        "--quantize-normal",
        "10",
    ]
    print("running", " ".join(cmd))
    subprocess.run(cmd, check=True)


def project_xy(co, *, back: bool) -> tuple[float, float]:
    # glTF / Filament: Y-up, front toward +Z (Blender export remaps Z-up → Y-up).
    x = float(co[0])
    if back:
        x = -x
    return x, float(co[1])


def front_facing_tris(
    vertices: np.ndarray, faces: np.ndarray, *, back: bool
) -> list[list[tuple[float, float]]]:
    _, normals = face_centroids_normals(vertices, faces)
    # Front camera sits on +Z looking toward -Z → keep n.z > 0 for front.
    keep_positive = not back
    tris: list[list[tuple[float, float]]] = []
    for face, normal in zip(faces, normals):
        if keep_positive and normal[2] <= 0.02:
            continue
        if not keep_positive and normal[2] >= -0.02:
            continue
        pts = [project_xy(vertices[i], back=back) for i in face]
        tris.append(pts)
    return tris


def write_svg(
    path: Path,
    meshes: list[tuple[str, np.ndarray, np.ndarray, np.ndarray | None]],
    *,
    back: bool,
) -> None:
    from muscle_map import SLUGS

    # Match export-muscles.py: SVG uses a lighter mesh (~45k faces).
    target_faces = 45_000
    total = sum(len(faces) for _, _, faces, _ in meshes)
    by_name: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    for name, verts, faces, _ in meshes:
        mesh = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
        if total > target_faces:
            want = max(32, int(round(len(faces) * (target_faces / total))))
            if want < len(faces):
                mesh = mesh.simplify_quadric_decimation(face_count=want)
        by_name[name] = (
            np.asarray(mesh.vertices, dtype=np.float64),
            np.asarray(mesh.faces, dtype=np.uint32),
        )
    print(
        "svg faces",
        sum(len(faces) for _, faces in by_name.values()),
        f"(from {total})",
    )
    grouped: dict[str, list[list[tuple[float, float]]]] = {}
    xs: list[float] = []
    ys: list[float] = []
    for slug in SLUGS:
        if slug not in by_name:
            grouped[slug] = []
            continue
        verts, faces = by_name[slug]
        tris = front_facing_tris(verts, faces, back=back)
        grouped[slug] = tris
        for tri in tris:
            for x, y in tri:
                xs.append(x)
                ys.append(y)
    if not xs:
        raise SystemExit(f"no facing triangles for {'back' if back else 'front'} svg")
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    width = max(1e-6, max_x - min_x)
    height = max(1e-6, max_y - min_y)
    pad = 0.04 * max(width, height)
    vb_x = min_x - pad
    vb_w = width + 2 * pad
    vb_h = height + 2 * pad
    px_h = 512
    px_w = px_h * (vb_w / vb_h)

    def ty(y: float) -> float:
        return (max_y + min_y) - y

    svg_min_y = ty(max_y) - pad
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb_x:.4f} {svg_min_y:.4f} {vb_w:.4f} {vb_h:.4f}" '
        f'width="{px_w:.0f}" height="{px_h:.0f}">',
        '<g fill="#6b6b70" stroke="none" fill-opacity="1">',
    ]
    for slug in SLUGS:
        tris = grouped.get(slug) or []
        if not tris:
            continue
        d_parts = [
            "M " + " L ".join(f"{x:.3f} {ty(y):.3f}" for x, y in tri) + " Z"
            for tri in tris
        ]
        parts.append(f'  <path id="{slug}" d="{" ".join(d_parts)}"/>')
    parts.append("</g></svg>\n")
    path.write_text("\n".join(parts), encoding="utf-8")


def combined_arrays(
    meshes: list[tuple[str, np.ndarray, np.ndarray, np.ndarray | None]],
):
    verts = np.concatenate([m[1] for m in meshes], axis=0)
    faces = []
    offset = 0
    for _, v, f, _ in meshes:
        faces.append(f + offset)
        offset += len(v)
    return verts, np.concatenate(faces, axis=0)


def main() -> None:
    args = parse_args()
    glb = args.glb
    load_path = args.source or glb
    print(f"loading {load_path}")
    meshes = load_meshes(load_path)

    side = args.side
    if side == "auto":
        verts0, faces0 = combined_arrays(meshes)
        neg = front_hit_fraction(verts0, faces0, -1.0)
        pos = front_hit_fraction(verts0, faces0, 1.0)
        print(f"front-hit front-facing frac: x<0={neg:.3f} x>=0={pos:.3f}")
        if neg > 0.95 and pos > 0.95:
            print("both halves already front-facing; nothing to flip")
            if args.write_svg:
                write_svg(glb.with_name("muscles-front.svg"), meshes, back=False)
                write_svg(glb.with_name("muscles-back.svg"), meshes, back=True)
                print("wrote muscles-front.svg / muscles-back.svg")
            return
        if pos < neg:
            side = "x-pos"
        elif neg < pos:
            side = "x-neg"
        else:
            raise SystemExit("could not detect an inverted half; both sides look similar")
    print(f"flipping half: {side}")

    fixed: list[tuple[str, np.ndarray, np.ndarray, np.ndarray | None]] = []
    flipped_total = 0
    for name, vertices, faces, normals in meshes:
        faces, normals, flipped = flip_half(vertices, faces, normals, side)
        flipped_total += flipped
        fixed.append((name, vertices, faces, normals))
    print(f"flipped {flipped_total} faces")

    verts, faces_arr = combined_arrays(fixed)
    print(
        "after: "
        f"x<0={front_hit_fraction(verts, faces_arr, -1.0):.3f} "
        f"x>=0={front_hit_fraction(verts, faces_arr, 1.0):.3f}"
    )

    raw_bytes = build_uncompressed_glb(fixed)
    with tempfile.TemporaryDirectory() as tmp:
        raw_path = Path(tmp) / "muscles-raw.glb"
        compressed_path = Path(tmp) / "muscles-draco.glb"
        raw_path.write_bytes(raw_bytes)
        print(f"raw glb {len(raw_bytes)} bytes")
        compress_with_gltf_transform(raw_path, compressed_path)
        shutil.copyfile(compressed_path, glb)
        print(f"wrote {glb} ({glb.stat().st_size} bytes)")

    if args.write_svg:
        write_svg(glb.with_name("muscles-front.svg"), fixed, back=False)
        write_svg(glb.with_name("muscles-back.svg"), fixed, back=True)
        print("wrote muscles-front.svg / muscles-back.svg")


if __name__ == "__main__":
    main()
