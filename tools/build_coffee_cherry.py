"""Genera assets/models/cereza-cafe.glb con Blender (sin interfaz).

Uso:
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/build_coffee_cherry.py

Modela una cereza de café (fruto ovalado, algo aplanado, con ombligo y hombro
del pedúnculo), su pedúnculo con calículo y dos hojas de cafeto opuestas.
Los materiales se crean con nodos procedurales y se hornean a texturas
(color, rugosidad, normal) para que el GLB funcione en la web.
"""
import math
import os
import random

import bpy
import bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "assets", "models", "cereza-cafe.glb"))
TEX = 2048
LEAF_TEX = 1024
random.seed(7)
WITH_LEAVES = False  # la cereza va sola, sin hojas

# ------------------------------------------------------------------ escena
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 8
scene.render.bake.margin = 8


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


# ------------------------------------------------------------------ fruto
bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=80, radius=1.0)
cherry = bpy.context.active_object
cherry.name = "Cereza"
for v in cherry.data.vertices:
    x, y, z = v.co
    theta = math.acos(max(-1.0, min(1.0, z)))  # 0 arriba, π abajo
    from_top = theta
    from_bottom = math.pi - theta
    # óvalo algo aplanado (dos granos dentro)
    x *= 0.86
    y *= 0.78
    z *= 1.08
    # hombro donde entra el pedúnculo
    z -= 0.13 * math.exp(-((from_top / 0.36) ** 2))
    # ombligo hundido con anillo levantado
    z += 0.07 * math.exp(-((from_bottom / 0.16) ** 2))
    z -= 0.025 * math.exp(-(((from_bottom - 0.24) / 0.07) ** 2))
    # leve asimetría orgánica
    x += 0.025 * math.sin(z * 2.3 + 0.4)
    y += 0.018 * math.cos(z * 1.7)
    v.co = (x, y, z)
smooth(cherry)

# ------------------------------------------------------------------ pedúnculo
top_z = max(v.co.z for v in cherry.data.vertices)
curve = bpy.data.curves.new("Pedunculo", type="CURVE")
curve.dimensions = "3D"
curve.bevel_depth = 0.045
curve.bevel_resolution = 6
curve.resolution_u = 24
spl = curve.splines.new("BEZIER")
spl.bezier_points.add(1)
p0, p1 = spl.bezier_points
p0.co = (0, 0, top_z - 0.06)
p0.handle_left = (0, 0, top_z - 0.2)
p0.handle_right = (0.02, 0.0, top_z + 0.2)
p1.co = (0.08, 0.02, top_z + 0.42)
p1.handle_left = (0.02, 0.0, top_z + 0.28)
p1.handle_right = (0.11, 0.03, top_z + 0.5)
p0.radius = 1.0
p1.radius = 0.7
stem = bpy.data.objects.new("Pedunculo", curve)
scene.collection.objects.link(stem)
bpy.context.view_layer.objects.active = stem
stem.select_set(True)
bpy.ops.object.convert(target="MESH")
stem = bpy.context.active_object
smooth(stem)
node_point = Vector((0.08, 0.02, top_z + 0.42))

# calículo: engrosamiento donde el pedúnculo toca el fruto
bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.085, location=(0, 0, top_z - 0.03))
collar = bpy.context.active_object
collar.name = "Caliculo"
collar.scale = (1.0, 1.0, 0.55)
bpy.ops.object.transform_apply(scale=True)
smooth(collar)

# ------------------------------------------------------------------ hojas
def make_leaf(name, length, width, seed):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=72, y_subdivisions=18, size=1.0)
    leaf = bpy.context.active_object
    leaf.name = name
    rnd = random.Random(seed)
    phase = rnd.uniform(0, 6)
    for v in leaf.data.vertices:
        u = v.co.x + 0.5          # 0 base → 1 punta
        s = v.co.y * 2.0          # -1 … 1
        w = width * (math.sin(math.pi * (u ** 0.7)) ** 0.85) * (1 - 0.12 * u)
        w = max(w, 0.004)
        x = u * length
        y = s * w * 0.5
        z = (-0.22 * (u ** 2) * length          # cae hacia la punta
             + abs(s) * w * 0.32                  # pliegue en V por la nervadura
             + math.sin(u * 17 + phase + s) * 0.025 * abs(s) * w * 3  # borde ondulado
             + (s ** 2) * 0.02 * math.sin(u * 40 + phase))            # acolchado entre venas
        v.co = (x, y, z)
    smooth(leaf)
    return leaf


leaves = []
if WITH_LEAVES:
    leaf_a = make_leaf("HojaA", 2.45, 0.92, 1)
    leaf_b = make_leaf("HojaB", 2.15, 0.82, 2)
    for leaf, rot in ((leaf_a, (-0.95, -0.2, math.radians(160))), (leaf_b, (0.9, 0.25, math.radians(16)))):
        leaf.location = node_point
        leaf.rotation_euler = rot
    leaves = [leaf_a, leaf_b]

# ------------------------------------------------------------------ utilidades de nodos
def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m, nt, bsdf


def node(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, val in inputs.items():
        if k in n.inputs:
            n.inputs[k].default_value = val
        else:
            setattr(n, k, val)
    return n


def ramp(nt, src, stops):
    r = nt.nodes.new("ShaderNodeValToRGB")
    el = r.color_ramp.elements
    el[0].position, el[0].color = stops[0]
    el[1].position, el[1].color = stops[1]
    for pos, col in stops[2:]:
        e = el.new(pos)
        e.color = col
    nt.links.new(src, r.inputs["Fac"])
    return r


def mix(nt, a, b, fac, blend="MIX"):
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    m.blend_type = blend
    for src, idx in ((fac, 0), (a, 6), (b, 7)):
        if isinstance(src, (tuple, list)):
            m.inputs[idx].default_value = src
        elif isinstance(src, float):
            m.inputs[idx].default_value = src
        else:
            nt.links.new(src, m.inputs[idx])
    return m.outputs[2]


def math_node(nt, op, a, b=None):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for idx, src in ((0, a), (1, b)):
        if src is None:
            continue
        if isinstance(src, float):
            n.inputs[idx].default_value = src
        else:
            nt.links.new(src, n.inputs[idx])
    return n.outputs[0]


# ------------------------------------------------------------------ material fruto (procedural)
cm, nt, bsdf = new_mat("CerezaPiel")
tc = nt.nodes.new("ShaderNodeTexCoord")
sep = nt.nodes.new("ShaderNodeSeparateXYZ")
nt.links.new(tc.outputs["Object"], sep.inputs[0])
# altura 0 (abajo) → 1 (arriba)
h = node(nt, "ShaderNodeMapRange")
nt.links.new(sep.outputs["Z"], h.inputs["Value"])
h.inputs["From Min"].default_value = -1.0
h.inputs["From Max"].default_value = 0.98
mott = node(nt, "ShaderNodeTexNoise", Scale=2.8, Detail=6.0, Roughness=0.55)
nt.links.new(tc.outputs["Object"], mott.inputs["Vector"])
fine = node(nt, "ShaderNodeTexNoise", Scale=22.0, Detail=10.0, Roughness=0.6)
nt.links.new(tc.outputs["Object"], fine.inputs["Vector"])
streak_vec = node(nt, "ShaderNodeMapping")
streak_vec.inputs["Scale"].default_value = (9.0, 9.0, 1.2)
nt.links.new(tc.outputs["Object"], streak_vec.inputs["Vector"])
streak = node(nt, "ShaderNodeTexNoise", Scale=3.0, Detail=4.0)
nt.links.new(streak_vec.outputs[0], streak.inputs["Vector"])
dots = node(nt, "ShaderNodeTexVoronoi", Scale=110.0)
nt.links.new(tc.outputs["Object"], dots.inputs["Vector"])
dot_mask = ramp(nt, dots.outputs["Distance"], [(0.0, (1, 1, 1, 1)), (0.09, (0, 0, 0, 1))])

base = mix(nt, (0.16, 0.004, 0.005, 1), (0.30, 0.022, 0.008, 1), math_node(nt, "MULTIPLY", mott.outputs["Fac"], 0.8))
base = mix(nt, base, (0.09, 0.002, 0.004, 1), math_node(nt, "MULTIPLY", streak.outputs["Fac"], 0.35))
top_r = ramp(nt, h.outputs[0], [(0.62, (0, 0, 0, 1)), (1.0, (1, 1, 1, 1))])
base = mix(nt, base, (0.035, 0.002, 0.003, 1), top_r.outputs[0])
bot_r = ramp(nt, h.outputs[0], [(0.0, (1, 1, 1, 1)), (0.1, (0, 0, 0, 1))])
base = mix(nt, base, (0.06, 0.006, 0.004, 1), math_node(nt, "MULTIPLY", bot_r.outputs[0], 0.7))
navel_r = ramp(nt, h.outputs[0], [(0.0, (1, 1, 1, 1)), (0.035, (0, 0, 0, 1))])
base = mix(nt, base, (0.035, 0.018, 0.01, 1), navel_r.outputs[0])
base = mix(nt, base, (0.34, 0.07, 0.03, 1), math_node(nt, "MULTIPLY", dot_mask.outputs[0], 0.25))
nt.links.new(base, bsdf.inputs["Base Color"])

rough = math_node(nt, "ADD", math_node(nt, "MULTIPLY", fine.outputs["Fac"], 0.22), 0.26)
rough = math_node(nt, "ADD", rough, math_node(nt, "MULTIPLY", dot_mask.outputs[0], 0.25))
rough = math_node(nt, "ADD", rough, math_node(nt, "MULTIPLY", navel_r.outputs[0], 0.5))
nt.links.new(rough, bsdf.inputs["Roughness"])

height = math_node(nt, "ADD", math_node(nt, "MULTIPLY", fine.outputs["Fac"], 0.55), math_node(nt, "MULTIPLY", mott.outputs["Fac"], 0.25))
height = math_node(nt, "SUBTRACT", height, math_node(nt, "MULTIPLY", dot_mask.outputs[0], 0.35))
bump = node(nt, "ShaderNodeBump", Strength=0.22, Distance=0.02)
nt.links.new(height, bump.inputs["Height"])
nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
cherry.data.materials.append(cm)

if WITH_LEAVES:
    # ------------------------------------------------------------------ material hoja (procedural, en UV)
    lm, nt, bsdf = new_mat("HojaCafe")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs[0])
    centered = math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", sep.outputs["Y"], 0.5))
    midrib = ramp(nt, centered, [(0.0, (1, 1, 1, 1)), (0.012, (0, 0, 0, 1))])
    # venas laterales: líneas inclinadas hacia la punta
    lat = math_node(nt, "SUBTRACT", math_node(nt, "MULTIPLY", sep.outputs["X"], 13.0), math_node(nt, "MULTIPLY", centered, 7.0))
    lat = math_node(nt, "FRACT", lat)
    lat = math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", lat, 0.5))
    veins = ramp(nt, lat, [(0.44, (0, 0, 0, 1)), (0.5, (1, 1, 1, 1))])
    vein_all = math_node(nt, "MAXIMUM", midrib.outputs[0], math_node(nt, "MULTIPLY", veins.outputs[0], 0.75))
    lnoise = node(nt, "ShaderNodeTexNoise", Scale=14.0, Detail=8.0)
    nt.links.new(tc.outputs["UV"], lnoise.inputs["Vector"])
    edge = ramp(nt, centered, [(0.4, (0, 0, 0, 1)), (0.5, (1, 1, 1, 1))])
    lbase = mix(nt, (0.012, 0.045, 0.016, 1), (0.03, 0.08, 0.025, 1), lnoise.outputs["Fac"])
    lbase = mix(nt, lbase, (0.09, 0.17, 0.05, 1), math_node(nt, "MULTIPLY", vein_all, 0.8))
    lbase = mix(nt, lbase, (0.06, 0.06, 0.02, 1), math_node(nt, "MULTIPLY", edge.outputs[0], 0.4))
    nt.links.new(lbase, bsdf.inputs["Base Color"])
    lrough = math_node(nt, "ADD", math_node(nt, "MULTIPLY", lnoise.outputs["Fac"], 0.15), 0.22)
    lrough = math_node(nt, "ADD", lrough, math_node(nt, "MULTIPLY", vein_all, 0.2))
    nt.links.new(lrough, bsdf.inputs["Roughness"])
    lheight = math_node(nt, "SUBTRACT", math_node(nt, "MULTIPLY", lnoise.outputs["Fac"], 0.3), vein_all)
    lbump = node(nt, "ShaderNodeBump", Strength=0.35, Distance=0.01)
    nt.links.new(lheight, lbump.inputs["Height"])
    nt.links.new(lbump.outputs["Normal"], bsdf.inputs["Normal"])
    leaf_a.data.materials.append(lm)
    leaf_b.data.materials.append(lm)

# ------------------------------------------------------------------ materiales simples
def simple(name, color, rough):
    m, nt, b = new_mat(name)
    b.inputs["Base Color"].default_value = color
    b.inputs["Roughness"].default_value = rough
    return m

stem_mat = simple("Pedunculo", (0.05, 0.065, 0.02, 1), 0.6)
stem.data.materials.append(stem_mat)
collar.data.materials.append(stem_mat)

# ------------------------------------------------------------------ horneado
def bake_object(obj, mat, size, prefix):
    nt = mat.node_tree
    imgs = {}
    for kind, colorspace in (("color", "sRGB"), ("rough", "Non-Color"), ("normal", "Non-Color")):
        img = bpy.data.images.new(f"{prefix}_{kind}", size, size, alpha=False)
        img.colorspace_settings.name = colorspace
        imgs[kind] = img
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for kind, btype in (("color", "DIFFUSE"), ("rough", "ROUGHNESS"), ("normal", "NORMAL")):
        tex_node.image = imgs[kind]
        nt.nodes.active = tex_node
        tex_node.select = True
        if btype == "DIFFUSE":
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
        else:
            bpy.ops.object.bake(type=btype)
    nt.nodes.remove(tex_node)
    return imgs


def rebuild(mat, imgs):
    """Sustituye los nodos procedurales por texturas horneadas (exportables a glTF)."""
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs["BSDF"], out.inputs["Surface"])
    c = nt.nodes.new("ShaderNodeTexImage"); c.image = imgs["color"]
    r = nt.nodes.new("ShaderNodeTexImage"); r.image = imgs["rough"]
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = imgs["normal"]
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(c.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(r.outputs["Color"], b.inputs["Roughness"])
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Metallic"].default_value = 0.0


cherry_imgs = bake_object(cherry, cm, TEX, "cereza")
rebuild(cm, cherry_imgs)
if WITH_LEAVES:
    rebuild(lm, bake_object(leaf_a, lm, LEAF_TEX, "hoja"))

# ------------------------------------------------------------------ jerarquía y exportación
root = bpy.data.objects.new("CerezaCafe", None)
scene.collection.objects.link(root)
for obj in (cherry, stem, collar, *leaves):
    obj.parent = root

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_image_format="WEBP",
    export_image_quality=85,
    export_texcoords=True,
    export_normals=True,
    export_tangents=True,
    export_materials="EXPORT",
)
print("GLB_OK", OUT, os.path.getsize(OUT))
