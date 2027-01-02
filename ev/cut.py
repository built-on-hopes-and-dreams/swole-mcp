"""Temporary: cuts the hip flexors and the neck out of Z-Anatomy's own file, in place, with a few muscles the app has to line them up by."""
import bpy, bmesh, re, sys, glob, base64, zlib, struct
f = sorted(glob.glob('z/**/*.blend', recursive=True), key=lambda p: -__import__('os').path.getsize(p)); print('BLENDS', f)
bpy.ops.wm.open_mainfile(filepath=f[0])
print('COLLECTIONS', [c.name for c in bpy.data.collections][:60])
col = bpy.data.collections.get('4: Muscular system'); obs = [o for o in (col.all_objects if col else bpy.data.objects) if o.type == 'MESH' and o.data and not any('insertions' in c.name.lower() for c in o.users_collection)]
want = re.compile(r'iliacus|psoas|sternocleido|scalen|spleni|semispinalis c|longus c|longissimus c|platysma|hyoid|sternothyr|digastric|rectus capitis|obliquus capitis|suboccip', re.I)
ref = re.compile(r'^(Rectus femoris muscle|Pectoralis minor muscle|Descending part of trapezius muscle|Levator scapulae( muscle)?|Gracilis( muscle)?)\.[lr]$', re.I)
def mesh(ob):
    dg = bpy.context.evaluated_depsgraph_get(); m = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); b = bmesh.new(); b.from_mesh(m); b.transform(ob.matrix_world)
    if ob.matrix_world.determinant() < 0: bmesh.ops.reverse_faces(b, faces=b.faces)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4); bmesh.ops.triangulate(b, faces=b.faces); m2 = bpy.data.meshes.new('x'); b.to_mesh(m2); n = len(m2.polygons)
    if n > 4000:
        o = bpy.data.objects.new('x', m2); bpy.context.scene.collection.objects.link(o); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = 4000 / n; d.use_collapse_triangulate = True
        bpy.context.view_layer.update(); m2 = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    return n, m2
for o in sorted(obs, key=lambda o: o.name):
    if not (want.search(o.name) or ref.match(o.name)): continue
    n, m = mesh(o); v = [c for x in m.vertices for c in x.co]; m.calc_loop_triangles(); t = [i for x in m.loop_triangles for i in x.vertices]
    if not v: print('EMPTY', o.name); continue
    s = base64.b64encode(zlib.compress(struct.pack(f'<{len(v)}f', *v) + struct.pack(f'<{len(t)}I', *t), 9)).decode()
    print('MUSCLE', o.name.replace(' ', '_'), n, len(v) // 3, len(t) // 3)
    for i in range(0, len(s), 8000): print('PART', o.name.replace(' ', '_'), i // 8000, s[i:i + 8000])
