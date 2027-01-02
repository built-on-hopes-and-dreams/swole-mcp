"""Adds muscles to the app's body from the same Z-Anatomy file it was made from (ADR 0120): the hip flexors and the neck.

    python scripts/z-anatomy/add-muscles.py cut <Startup.blend> <cut.npz>      with bpy 4.2 (pip, Python 3.11): cuts them out, in place
    python scripts/z-anatomy/add-muscles.py pack <cut.npz>                     with numpy: writes apps/mobile/assets/body/muscles-added.bin
    npm run body:build && python3 scripts/body/site-pictures.py

The file: https://github.com/Z-Anatomy/Models-of-human-anatomy (Z-Anatomy.zip, sha256 e029688545627bd0214b269e1063143abb580aad72b2c2445d6d8a9a0d9da736),
CC BY-SA 4.0. Which parts make which muscle is in packages/shared/src/muscles/taxonomy.json.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np

from muscle_map import ADDED_GROUPS

ROOT = Path(__file__).resolve().parents[2]
MOST = 4000  # triangles a part keeps; body:build thins them further
# From Blender's world (z up) to the app's (y up, its middle at 0), measured on five muscles that both files hold: none is off by more than 1 mm.
TO_APP = np.array([0, -0.7913, 0.0007])


def added():
    groups = json.loads((ROOT / 'packages/shared/src/muscles/taxonomy.json').read_text())['groups']
    return [m for g in groups if g['id'] in ADDED_GROUPS for m in g['children']]


def cut(blend, out):
    import bmesh
    import bpy

    bpy.ops.wm.open_mainfile(filepath=blend)
    parts = {}
    for name in [mesh for m in added() for mesh in m['meshes']]:
        ob = bpy.data.objects[name]
        b = bmesh.new()
        b.from_mesh(bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())))
        b.transform(ob.matrix_world)
        if ob.matrix_world.determinant() < 0:  # a mirrored half comes inside out
            bmesh.ops.reverse_faces(b, faces=b.faces)
        bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4)
        bmesh.ops.triangulate(b, faces=b.faces)
        mesh = bpy.data.meshes.new(name)
        b.to_mesh(mesh)
        if len(mesh.polygons) > MOST:
            thin = bpy.data.objects.new(name, mesh)
            bpy.context.scene.collection.objects.link(thin)
            less = thin.modifiers.new('less', 'DECIMATE')
            less.ratio, less.use_collapse_triangulate = MOST / len(mesh.polygons), True
            bpy.context.view_layer.update()
            mesh = bpy.data.meshes.new_from_object(thin.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        mesh.calc_loop_triangles()
        parts[name + '|v'] = np.array([v.co for v in mesh.vertices], np.float32)
        parts[name + '|f'] = np.array([t.vertices for t in mesh.loop_triangles], np.uint32)
    np.savez_compressed(out, **parts)


def pack(source):
    """The layout of muscles-pick.bin (export-muscle-pick.py)."""
    parts = np.load(source)
    packed = []
    for m in added():
        points, faces, n = [], [], 0
        for name in m['meshes']:
            v = parts[name + '|v']
            points.append(np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1) + TO_APP)
            faces.append(parts[name + '|f'] + n)
            n += len(v)
        v, f = np.concatenate(points), np.concatenate(faces)
        lo, hi = v.min(0).astype(np.float32), v.max(0).astype(np.float32)
        q = np.clip(np.rint((v - lo) / (hi - lo) * 65535), 0, 65535).astype(np.uint16)
        slug = m['id'].encode()
        packed.append(struct.pack('<B', len(slug)) + slug + lo.tobytes() + hi.tobytes() + struct.pack('<I', len(v)) + q.tobytes() + struct.pack('<I', len(f)) + f.astype(np.uint16).tobytes())
    out = ROOT / 'apps/mobile/assets/body/muscles-added.bin'
    out.write_bytes(b'MPCK' + struct.pack('<HH', 1, len(packed)) + b''.join(packed))
    print(out.relative_to(ROOT), out.stat().st_size)


if __name__ == '__main__':
    {'cut': cut, 'pack': pack}[sys.argv[1]](*sys.argv[2:])
