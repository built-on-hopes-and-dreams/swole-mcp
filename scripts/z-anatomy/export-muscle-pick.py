"""Decode muscles.glb into a quantized triangle soup for exact 3D picking.

The shipped GLB is Draco-compressed, so the app cannot read vertices at
runtime. This writes muscles-pick.bin beside it (GLB local space, same
node names as gym slugs).

  uv run --with trimesh --with DracoPy --with numpy \\
    python scripts/z-anatomy/export-muscle-pick.py \\
    --glb apps/mobile/assets/body/muscles.glb
"""

from __future__ import annotations

import argparse
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh

from muscle_map import SLUGS

MAGIC = b"MPCK"
VERSION = 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--glb",
        type=Path,
        required=True,
        help="Path to muscles.glb",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output .bin (default: muscles-pick.bin beside the GLB)",
    )
    return parser.parse_args()


def quantize(vertices: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    mins = vertices.min(axis=0)
    maxs = vertices.max(axis=0)
    span = np.maximum(maxs - mins, 1e-12)
    q = np.clip(
        np.rint((vertices - mins) / span * 65535.0),
        0,
        65535,
    ).astype(np.uint16)
    return mins.astype(np.float32), maxs.astype(np.float32), q


def main() -> None:
    args = parse_args()
    glb = args.glb
    out = args.out if args.out is not None else glb.with_name("muscles-pick.bin")
    scene = trimesh.load(str(glb), force="scene")
    packed: list[tuple[str, bytes]] = []
    for slug in SLUGS:
        transform, geom_name = scene.graph.get(slug)
        if geom_name is None or geom_name not in scene.geometry:
            raise SystemExit(f"GLB missing mesh {slug}")
        geom = scene.geometry[geom_name]
        mesh = geom.copy()
        mesh.apply_transform(transform)
        mesh.merge_vertices(merge_tex=True, merge_norm=True)
        if len(mesh.vertices) > 65535:
            raise SystemExit(f"{slug} has {len(mesh.vertices)} verts; need uint16 indices")
        mins, maxs, quantized = quantize(np.asarray(mesh.vertices, dtype=np.float64))
        faces = np.asarray(mesh.faces, dtype=np.uint16)
        name = slug.encode("ascii")
        payload = b"".join(
            (
                struct.pack("<B", len(name)),
                name,
                mins.tobytes(),
                maxs.tobytes(),
                struct.pack("<I", len(mesh.vertices)),
                quantized.tobytes(order="C"),
                struct.pack("<I", len(mesh.faces)),
                faces.tobytes(order="C"),
            )
        )
        packed.append((slug, payload))
        print(f"{slug}: {len(mesh.vertices)} verts {len(mesh.faces)} tris")

    blob = b"".join(
        (
            MAGIC,
            struct.pack("<HH", VERSION, len(packed)),
            *(payload for _, payload in packed),
        )
    )
    out.write_bytes(blob)
    print(f"wrote {out} ({len(blob)} bytes)")
    audit = Path(__file__).resolve().parent / "audit-muscle-atlas.py"
    subprocess.check_call(
        [sys.executable, str(audit), "--assets", str(out.parent)],
    )


if __name__ == "__main__":
    main()
