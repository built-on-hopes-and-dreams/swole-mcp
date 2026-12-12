"""Render a clean front/back preview of the exported gym GLB (no Z-Anatomy UI)."""

from __future__ import annotations

import argparse
import os
import sys


def argv_after_dash() -> list[str]:
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1 :]
    return []


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument("--glb", required=True)
    p.add_argument("--out-dir", required=True)
    return p.parse_args(argv_after_dash())


def bounds(objects):
    from mathutils import Vector

    mins = Vector((1e12, 1e12, 1e12))
    maxs = Vector((-1e12, -1e12, -1e12))
    for ob in objects:
        for vert in ob.data.vertices:
            w = ob.matrix_world @ vert.co
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)
    return mins, maxs


def render_view(bpy, scene, filepath, *, cam_loc, look_at, ortho: float):
    cam_data = bpy.data.cameras.new("preview")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho
    cam_ob = bpy.data.objects.new("preview", cam_data)
    scene.collection.objects.link(cam_ob)
    cam_ob.location = cam_loc

    target = bpy.data.objects.new("preview_target", None)
    scene.collection.objects.link(target)
    target.location = look_at
    track = cam_ob.constraints.new("TRACK_TO")
    track.target = target
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    scene.view_layers[0].update()
    scene.camera = cam_ob

    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.render.film_transparent = True
    scene.render.resolution_x = 640
    scene.render.resolution_y = 1024
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    cam_ob.constraints.remove(track)
    bpy.data.objects.remove(cam_ob, do_unlink=True)
    bpy.data.objects.remove(target, do_unlink=True)
    bpy.data.cameras.remove(cam_data)


def main() -> None:
    args = parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    import bpy

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    bpy.ops.import_scene.gltf(filepath=args.glb)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise SystemExit("glb had no meshes")
    print("imported", [o.name for o in meshes])

    mins, maxs = bounds(meshes)
    center = (mins + maxs) * 0.5
    size = maxs - mins
    print("size", tuple(round(c, 4) for c in size), "center", tuple(round(c, 4) for c in center))
    ortho = max(size.x, size.z) * 1.15
    dist = max(size.x, size.y, size.z) * 2.5
    scene = bpy.context.scene
    from mathutils import Vector

    render_view(
        bpy,
        scene,
        os.path.join(args.out_dir, "preview-front.png"),
        cam_loc=center + Vector((0.0, -dist, 0.0)),
        look_at=center,
        ortho=ortho,
    )
    render_view(
        bpy,
        scene,
        os.path.join(args.out_dir, "preview-back.png"),
        cam_loc=center + Vector((0.0, dist, 0.0)),
        look_at=center,
        ortho=ortho,
    )
    print("previews written")


if __name__ == "__main__":
    main()
