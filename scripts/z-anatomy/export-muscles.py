"""Export a gym-muscle GLB + SVG overlays from Z-Anatomy.

Run with Windows Blender (this atlas is a .blend on D:):

  "/c/Program Files/Blender Foundation/Blender 3.6/blender.exe" --background \\
    "D:\\Bored\\gym\\Z-Anatomy\\Startup.blend" \\
    --python scripts/z-anatomy/export-muscles.py -- \\
    --out-dir apps/mobile/assets/body
"""

from __future__ import annotations

import argparse
import json
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from muscle_map import BLEND_SLUGS, SLUGS, slug_for  # noqa: E402

TARGET_FACES = 200_000
MIN_RATIO = 0.05
MIN_VERTS = 24
MUSCLE_COLLECTION = "4: Muscular system"
# Keep in lockstep with MUSCLE_MAP_3D_ALPHA / ABS_OBLIQUE_BLEND_SLUGS in the app.
MUSCLE_ALPHA = 0.4


def _argv_after_double_dash() -> list[str]:
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1 :]
    return []


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--out-dir",
        required=True,
        help="Directory for muscles.glb, muscles-front.svg, muscles-back.svg, manifest.json",
    )
    return parser.parse_args(_argv_after_double_dash())


def strip_numeric_suffix(name: str) -> str:
    if len(name) > 4 and name[-4] == "." and name[-3:].isdigit():
        return name[:-4]
    return name


def classify_objects(bpy) -> dict[str, list]:
    grouped: dict[str, list] = {slug: [] for slug in SLUGS}
    muscle_col = bpy.data.collections.get(MUSCLE_COLLECTION)
    candidates = (
        list(muscle_col.all_objects) if muscle_col is not None else list(bpy.data.objects)
    )
    for ob in candidates:
        if ob.type != "MESH" or ob.data is None:
            continue
        if any("insertions" in col.name.lower() for col in ob.users_collection):
            continue
        slug = slug_for(strip_numeric_suffix(ob.name))
        if slug is None:
            continue
        grouped[slug].append(ob)
    return grouped


def matrix_is_negative(matrix) -> bool:
    """True when matrix_world mirrors (negative scale) — reverses face winding."""
    # Blender Matrix.is_negative (3.x+) matches the linear-part handedness test.
    is_negative = getattr(matrix, "is_negative", None)
    if isinstance(is_negative, bool):
        return is_negative
    return matrix.determinant() < 0


def evaluated_bmesh(bpy, bmesh, ob):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = ob.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(evaluated)
    if len(mesh.vertices) < MIN_VERTS:
        bpy.data.meshes.remove(mesh)
        return None
    temp = bmesh.new()
    temp.from_mesh(mesh)
    world = ob.matrix_world.copy()
    temp.transform(world)
    # Mirrored Z-Anatomy .l/.r parts use negative scale; transform alone
    # keeps the old winding so fronts become backs under back-face culling.
    # Docs: bmesh.ops.reverse_faces — "Reverses the winding … flipping the normal."
    if matrix_is_negative(world):
        bmesh.ops.reverse_faces(temp, faces=temp.faces)
    temp.normal_update()
    bpy.data.meshes.remove(mesh)
    return temp


def merge_world_meshes(bpy, bmesh, objects, name: str):
    bm = bmesh.new()
    for ob in objects:
        temp = evaluated_bmesh(bpy, bmesh, ob)
        if temp is None:
            continue
        vert_map = {v: bm.verts.new(v.co) for v in temp.verts}
        bm.verts.ensure_lookup_table()
        for face in temp.faces:
            try:
                bm.faces.new(vert_map[v] for v in face.verts)
            except ValueError:
                pass
        temp.free()
    if bm.verts:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return mesh


def decimate(bpy, ob, ratio: float) -> None:
    if ratio >= 0.995:
        return
    ratio = max(MIN_RATIO, min(1.0, ratio))
    mod = ob.modifiers.new("Decimate", "DECIMATE")
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = ob.evaluated_get(depsgraph)
    collapsed = bpy.data.meshes.new_from_object(evaluated)
    old = ob.data
    ob.modifiers.clear()
    ob.data = collapsed
    if old.users == 0:
        bpy.data.meshes.remove(old)


def combined_bounds(objects):
    from mathutils import Vector

    mins = Vector((1e12, 1e12, 1e12))
    maxs = Vector((-1e12, -1e12, -1e12))
    for ob in objects:
        for vert in ob.data.vertices:
            world = ob.matrix_world @ vert.co
            mins.x = min(mins.x, world.x)
            mins.y = min(mins.y, world.y)
            mins.z = min(mins.z, world.z)
            maxs.x = max(maxs.x, world.x)
            maxs.y = max(maxs.y, world.y)
            maxs.z = max(maxs.z, world.z)
    return mins, maxs


def translate_mesh(mesh, delta) -> None:
    for vert in mesh.vertices:
        vert.co -= delta
    mesh.update()


def project_xy(co, *, back: bool, y_sign: float):
    # Body facing -Y means y_sign < 0; front camera looks from -Y.
    x = co.x
    if back:
        x = -x
    elif y_sign > 0:
        x = -x
    return x, co.z


def front_facing_tris(ob, *, back: bool, y_sign: float):
    """Project triangles that face the camera. Not a convex hull."""
    mesh = ob.data
    mesh.calc_loop_triangles()
    # y_sign < 0 → chest is toward -Y → front camera looks from -Y → keep n.y < 0
    front_wants_negative = y_sign < 0
    keep_negative = (not back) if front_wants_negative else back
    tris: list[list[tuple[float, float]]] = []
    verts = mesh.vertices
    for tri in mesh.loop_triangles:
        n = tri.normal
        if keep_negative and n.y >= -0.02:
            continue
        if not keep_negative and n.y <= 0.02:
            continue
        pts = [project_xy(verts[i].co, back=back, y_sign=y_sign) for i in tri.vertices]
        tris.append(pts)
    return tris


def write_svg(path: str, objects, *, back: bool, y_sign: float) -> None:
    grouped: dict[str, list[list[tuple[float, float]]]] = {}
    xs: list[float] = []
    ys: list[float] = []
    for ob in objects:
        tris = front_facing_tris(ob, back=back, y_sign=y_sign)
        grouped[ob.name] = tris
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
    vb_x, vb_y = min_x - pad, min_y - pad
    vb_w, vb_h = width + 2 * pad, height + 2 * pad
    px_h = 512
    px_w = px_h * (vb_w / vb_h)

    def tx(x: float) -> float:
        return x

    def ty(y: float) -> float:
        return (max_y + min_y) - y  # flip Z into SVG y

    # Flip happens in ty; viewBox y also needs flipping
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
        d_parts = []
        for tri in tris:
            d_parts.append(
                "M "
                + " L ".join(f"{tx(x):.3f} {ty(y):.3f}" for x, y in tri)
                + " Z"
            )
        parts.append(f'  <path id="{slug}" d="{" ".join(d_parts)}"/>')
    parts.append("</g></svg>\n")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write("\n".join(parts))


def ensure_material(bpy, slug: str):
    mat = bpy.data.materials.get(slug) or bpy.data.materials.new(slug)
    mat.use_nodes = True
    blend = slug in BLEND_SLUGS
    alpha = MUSCLE_ALPHA if blend else 1.0
    principled = next(
        (n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"),
        None,
    )
    if principled is not None:
        principled.inputs["Base Color"].default_value = (0.42, 0.42, 0.45, 1.0)
        if "Alpha" in principled.inputs:
            principled.inputs["Alpha"].default_value = alpha
        if "Roughness" in principled.inputs:
            principled.inputs["Roughness"].default_value = 0.55
        if "Specular" in principled.inputs:
            principled.inputs["Specular"].default_value = 0.15
    mat.diffuse_color = (0.42, 0.42, 0.45, alpha)
    if hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND" if blend else "OPAQUE"
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED" if blend else "DITHERED"
    if hasattr(mat, "shadow_method"):
        mat.shadow_method = "NONE"
    if hasattr(mat, "use_backface_culling"):
        mat.use_backface_culling = True
    return mat


def export_gltf(bpy, filepath: str, scene, objects) -> None:
    win = bpy.context.window_manager.windows[0]
    view_layer = scene.view_layers[0]
    kwargs = dict(
        filepath=filepath,
        check_existing=False,
        export_format="GLB",
        use_selection=True,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_apply=True,
    )
    # Draco is optional depending on the Blender build.
    kwargs["export_draco_mesh_compression_enable"] = True
    kwargs["export_draco_mesh_compression_level"] = 6
    with bpy.context.temp_override(window=win, scene=scene, view_layer=view_layer):
        if bpy.context.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.select_all(action="DESELECT")
        for ob in objects:
            ob.hide_set(False)
            ob.select_set(True)
        view_layer.objects.active = objects[0]
        try:
            bpy.ops.export_scene.gltf(**kwargs)
        except TypeError:
            kwargs.pop("export_draco_mesh_compression_enable", None)
            kwargs.pop("export_draco_mesh_compression_level", None)
            bpy.ops.export_scene.gltf(**kwargs)


def main() -> None:
    args = parse_args()
    out_dir = args.out_dir
    os.makedirs(out_dir, exist_ok=True)

    import bpy
    import bmesh
    from mathutils import Vector

    grouped = classify_objects(bpy)
    manifest = {
        "source": bpy.data.filepath,
        "slugs": {},
        "skippedEmpty": [],
    }

    export_col = bpy.data.collections.new("gym-muscles")
    scene = bpy.context.scene
    scene.collection.children.link(export_col)

    merged_objects = []
    for slug in SLUGS:
        sources = grouped[slug]
        manifest["slugs"][slug] = [ob.name for ob in sources]
        if not sources:
            manifest["skippedEmpty"].append(slug)
            print(f"WARNING: no meshes for {slug}")
            continue
        mesh = merge_world_meshes(bpy, bmesh, sources, slug)
        while bpy.data.objects.get(slug) is not None:
            bpy.data.objects[slug].name = f"{slug}__atlas"
        ob = bpy.data.objects.new(slug, mesh)
        ob.name = slug
        mesh.name = slug
        export_col.objects.link(ob)
        ob.data.materials.append(ensure_material(bpy, slug))
        merged_objects.append(ob)
        print(f"{slug}: {len(sources)} parts, {len(mesh.polygons)} faces")

    if not merged_objects:
        raise SystemExit("no gym muscles found")

    total_faces = sum(len(ob.data.polygons) for ob in merged_objects)
    ratio = TARGET_FACES / total_faces if total_faces > TARGET_FACES else 1.0
    print(f"faces before decimate={total_faces} ratio={ratio:.4f}")
    if ratio < 1.0:
        for ob in merged_objects:
            decimate(bpy, ob, ratio)
        total_faces = sum(len(ob.data.polygons) for ob in merged_objects)
        print(f"faces after decimate={total_faces}")

    mins, maxs = combined_bounds(merged_objects)
    center = (mins + maxs) * 0.5
    for ob in merged_objects:
        translate_mesh(ob.data, center)

    chest = next((o for o in merged_objects if o.name == "mid-chest"), None)
    back = next((o for o in merged_objects if o.name == "latissimus-dorsi"), None)
    y_sign = 1.0
    if chest is not None and back is not None:
        def centroid_y(ob):
            acc = Vector((0.0, 0.0, 0.0))
            for vert in ob.data.vertices:
                acc += vert.co
            return acc.y / max(1, len(ob.data.vertices))

        y_sign = 1.0 if centroid_y(chest) > centroid_y(back) else -1.0
        print(f"front faces {'+Y' if y_sign > 0 else '-Y'}")

    glb_path = os.path.join(out_dir, "muscles.glb")
    export_gltf(bpy, glb_path, scene, merged_objects)

    two_d_faces = sum(len(ob.data.polygons) for ob in merged_objects)
    two_d_ratio = min(1.0, 45_000 / max(1, two_d_faces))
    if two_d_ratio < 0.99:
        for ob in merged_objects:
            decimate(bpy, ob, two_d_ratio)
        print(
            "faces for svg/preview="
            f"{sum(len(ob.data.polygons) for ob in merged_objects)}"
        )

    write_svg(
        os.path.join(out_dir, "muscles-front.svg"),
        merged_objects,
        back=False,
        y_sign=y_sign,
    )
    write_svg(
        os.path.join(out_dir, "muscles-back.svg"),
        merged_objects,
        back=True,
        y_sign=y_sign,
    )
    # Do not render stills from Startup.blend — Z-Anatomy UI objects leak in.
    # Preview with: blender --background --python scripts/z-anatomy/render-glb-preview.py

    manifest["faces"] = total_faces
    manifest["glbBytes"] = os.path.getsize(glb_path)
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, indent=2)

    print(f"wrote {glb_path} ({manifest['glbBytes']} bytes)")
    print(
        "refresh picking with: uv run --with trimesh --with DracoPy --with numpy "
        "python scripts/z-anatomy/export-muscle-pick.py "
        f"--glb {glb_path}"
    )
    print(
        "then audit names vs measured height: "
        "python scripts/z-anatomy/audit-muscle-atlas.py "
        f"--assets {out_dir}"
    )
    print("done")


if __name__ == "__main__":
    main()
