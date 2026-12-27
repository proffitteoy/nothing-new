"""Full-scale study. Blender 4.5 LTS: blender -b --python scripts/build-project-room.py

Metres, Z-up. Editable geometry and procedural materials remain in study.blend.
Documented CC0 furniture and walnut sources live in design/projects-room/polyhaven.
Cycles transfers the authored base colour, surface normals, roughness, metalness
and local occlusion into PBR atlases. Lighting and reflections remain live in WebGL.
Finish with node scripts/encode-project-room.mjs --model. It replaces placement
proxies with the detailed headset, stationery, cup, mouse and keycaps, and adds
fittings to their owners. Keep the proxies for placement, bake and occlusion.
"""
import bpy
import math
import random
import numpy as np
import json
import os
from pathlib import Path
from mathutils import Vector, Matrix
from collections import defaultdict

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "projects-room"
SOURCE = ROOT / "design" / "projects-room"
FURNITURE = SOURCE / "polyhaven"
OUT.mkdir(parents=True, exist_ok=True)
SOURCE.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
groups = defaultdict(list)
native_materials = set()
current = "room"
random.seed(24)
details = json.loads((SOURCE / "study-details.json").read_text(encoding="utf-8"))
detail_ids = list(details["surfaces"])
detail_image = bpy.data.images.load(str(SOURCE / "study-details.png"))
detail_image.pack()


def material(name, color, roughness=.6, grain=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = roughness
    if grain:
        noise = m.node_tree.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = grain
        bump = m.node_tree.nodes.new("ShaderNodeBump")
        bump.inputs["Distance"].default_value = .00012
        bump.inputs["Strength"].default_value = .22
        m.node_tree.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        m.node_tree.links.new(bump.outputs["Normal"], p.inputs["Normal"])
    return m


wood = material("Oiled walnut", (.145, .105, .078), .48)
oak = material("Pale oak floor", (.40, .37, .32), .72)
cream = material("Powder coated chalk white", (.76, .80, .83), .55)
paper = material("Neutral white paper", (.86, .87, .86), .87)
ink = material("Charcoal anodized aluminium", (.019, .023, .028), .36)
rubber = material("Black rubber and mesh", (.014, .016, .019), .86)
blue = material("Slate blue cloth", (.13, .19, .235), .86, 480)
blue_light = material("Cool screen white", (.45, .63, .76), .48)
pink = material("Muted terracotta", (.38, .17, .105), .68)
wall = material("Mineral white plaster", (.78, .81, .84), .91)
glass = material("Overcast blue outside", (.59, .72, .79), .7)
gold = material("Brushed aluminium", (.28, .30, .33), .45)
graphite = material("Whiteboard marker", (.06, .085, .12), .8)
screen_white = material("LCD white", (.52, .59, .64), .45)
screen_dark = material("LCD charcoal", (.008, .014, .023), .45)
coffee = material("Fresh coffee", (.018, .010, .006), .24)
ceramic = material("Glazed porcelain", (.73, .79, .82), .26)
plastic = material("Satin black ABS", (.016,.020,.026), .57)
felt = material("Woven charcoal desk felt", (.045,.051,.057), .94, 650)
cork = material("Fine natural cork", (.29,.20,.12), .94, 340)
chrome = material("Steel fasteners", (.32,.35,.38), .29)
chrome.node_tree.nodes.get("Principled BSDF").inputs["Metallic"].default_value = 1
gold.node_tree.nodes.get("Principled BSDF").inputs["Metallic"].default_value = 1
ink.node_tree.nodes.get("Principled BSDF").inputs["Metallic"].default_value = .65

key_ivory = material("Chalk grey PBT", (.75, .78, .80), .72)
key_dark = material("Laptop key ABS", (.0144, .0212, .0296), .68)
page_edge = material("Uncoated page edges", (.76, .77, .75), .93)
# Fine page strata are colour variation, not thousands of extra mesh slivers.
n, l = page_edge.node_tree.nodes, page_edge.node_tree.links
wave = n.new("ShaderNodeTexWave")
wave.wave_type, wave.bands_direction = "BANDS", "Z"
wave.inputs["Scale"].default_value = 350
wave.inputs["Distortion"].default_value = 1.2
mix = n.new("ShaderNodeMixRGB")
mix.inputs[1].default_value = (.64, .65, .63, 1)
mix.inputs[2].default_value = (.83, .84, .81, 1)
l.new(wave.outputs["Color"], mix.inputs[0])
l.new(mix.outputs[0], n.get("Principled BSDF").inputs["Base Color"])

def detail_material(name, emission=False):
    mat = material(name, (1, 1, 1), .65)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    uv = nodes.new("ShaderNodeUVMap")
    uv.uv_map = "DetailUV"
    tex = nodes.new("ShaderNodeTexImage")
    tex.name = "Original printed artwork"
    tex.image = detail_image
    links.new(uv.outputs["UV"], tex.inputs["Vector"])
    output = nodes.get("Material Output")
    if emission:
        links.new(tex.outputs["Color"], output.inputs["Surface"])
    else:
        links.new(tex.outputs["Color"], nodes.get("Principled BSDF").inputs["Base Color"])
    return mat

printed = detail_material("Printed type and bookcloth")
lcd = detail_material("LCD pixels", True)

# Subtle grain follows real metre coordinates; no coarse speckled plaster.
for mat, scale, strength in [(wood, (2, 95, 5), .42), (oak, (3, 100, 6), .19),
                              (wall, (130, 130, 130), .022), (blue, (240,240,240), .05)]:
    n, l = mat.node_tree.nodes, mat.node_tree.links
    tex = n.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 1
    tex.inputs["Detail"].default_value = 3
    mapping = n.new("ShaderNodeVectorMath")
    mapping.operation = "MULTIPLY"
    mapping.inputs[1].default_value = scale
    coords = n.new("ShaderNodeTexCoord")
    l.new(coords.outputs["Object"], mapping.inputs[0])
    l.new(mapping.outputs[0], tex.inputs["Vector"])
    mix = n.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = strength
    mix.inputs[1].default_value = mat.diffuse_color
    if mat == oak:
        # Keep the floor continuous. Submillimetre bevels otherwise become noisy
        # UV islands and dotted geometry edges in the browser's distant view.
        rotate = n.new("ShaderNodeVectorRotate")
        rotate.rotation_type = "AXIS_ANGLE"
        rotate.inputs["Angle"].default_value = math.pi/2
        l.new(coords.outputs["Object"], rotate.inputs["Vector"])
        boards = n.new("ShaderNodeTexBrick")
        boards.offset, boards.offset_frequency = 1/3, 1
        boards.inputs["Scale"].default_value = 1
        boards.inputs["Brick Width"].default_value = 1.5
        boards.inputs["Row Height"].default_value = .18
        boards.inputs["Mortar Size"].default_value = .001
        boards.inputs["Mortar Smooth"].default_value = .1
        boards.inputs["Color1"].default_value = mat.diffuse_color
        boards.inputs["Color2"].default_value = (.39, .36, .31, 1)
        boards.inputs["Mortar"].default_value = (.34, .32, .29, 1)
        l.new(rotate.outputs["Vector"], boards.inputs["Vector"])
        l.new(boards.outputs["Color"], mix.inputs[1])
    l.new(tex.outputs["Fac"], mix.inputs[2])
    l.new(mix.outputs[0], n.get("Principled BSDF").inputs["Base Color"])

# Real walnut colour and roughness retain their documented metre scale.
n, l = wood.node_tree.nodes, wood.node_tree.links
coords = n.new("ShaderNodeTexCoord")
for channel, filename in [("Base Color", "diff"), ("Roughness", "rough")]:
    image = bpy.data.images.load(str(FURNITURE / ("american_walnut_veneer_"+filename+"_2k.jpg")))
    image.pack()
    if channel != "Base Color": image.colorspace_settings.name = "Non-Color"
    tex = n.new("ShaderNodeTexImage")
    tex.image, tex.projection, tex.projection_blend = image, "BOX", .12
    l.new(coords.outputs["Object"], tex.inputs["Vector"])
    l.new(tex.outputs["Color"], n.get("Principled BSDF").inputs[channel])
    if channel == "Roughness":
        bump = n.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = .18
        bump.inputs["Distance"].default_value = .0002
        l.new(tex.outputs["Color"], bump.inputs["Height"])
        l.new(bump.outputs["Normal"], n.get("Principled BSDF").inputs["Normal"])

# Photographed floor at its documented 1.7 m tile scale, with matching surface data.
n, l = oak.node_tree.nodes, oak.node_tree.links
coords = n.new("ShaderNodeTexCoord")
mapping = n.new("ShaderNodeVectorMath")
mapping.operation = "SCALE"
mapping.inputs[3].default_value = 1/1.7
l.new(coords.outputs["Object"], mapping.inputs[0])
for channel, filename in [("Base Color","diff"),("Roughness","rough"),("Normal","nor_gl")]:
    image = bpy.data.images.load(str(FURNITURE/("laminate_floor_02_"+filename+"_2k.jpg")))
    image.pack()
    if channel != "Base Color": image.colorspace_settings.name = "Non-Color"
    texture = n.new("ShaderNodeTexImage")
    texture.image = image
    l.new(mapping.outputs[0], texture.inputs["Vector"])
    if channel == "Normal":
        normal = n.new("ShaderNodeNormalMap")
        normal.uv_map = "SourceUV"
        l.new(texture.outputs["Color"], normal.inputs["Color"])
        l.new(normal.outputs["Normal"], n.get("Principled BSDF").inputs["Normal"])
    else: l.new(texture.outputs["Color"], n.get("Principled BSDF").inputs[channel])
    uv = n.get("Floor tile UV") or n.new("ShaderNodeUVMap")
    uv.name, uv.uv_map = "Floor tile UV", "SourceUV"
    l.new(uv.outputs["UV"], texture.inputs["Vector"])
native_materials.add(oak)

def finish(obj, name, mat):
    obj.name = name
    obj.data.materials.append(mat)
    groups[current].append(obj)
    return obj


def box(name, pos, size, mat, bevel=.003, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o = bpy.context.object
    o.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        b = o.modifiers.new("Soft manufactured edges", "BEVEL")
        b.width, b.segments = bevel, 5 if bevel >= .004 else 2 if bevel >= .001 else 1
        bpy.ops.object.modifier_apply(modifier=b.name)
        o.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
        bpy.ops.object.modifier_apply(modifier="Weighted normals")
    if rot:
        o.rotation_euler = rot
    return finish(o, name, mat)


def cylinder(name, pos, radius, depth, mat, vertices=24, rot=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=pos)
    o = bpy.context.object
    if rot:
        o.rotation_euler = rot
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return finish(o, name, mat)


def ball(name, pos, radius, mat, segments=24, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius, location=pos)
    o = bpy.context.object
    for p in o.data.polygons:
        p.use_smooth = True
    return finish(o, name, mat)


def lathe(name, pos, profile, mat, segments=40, rot=None):
    vertices, rings, faces = [], [], []
    for radius, height in profile:
        ring = []
        for i in range(segments if radius else 1):
            angle = i*math.tau/segments
            ring.append(len(vertices))
            vertices.append((radius*math.cos(angle), radius*math.sin(angle), height))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i+1) % segments
            faces.append((a[0], b[j], b[i]) if len(a) == 1 else
                         (a[i], a[j], b[0]) if len(b) == 1 else (a[i], a[j], b[j], b[i]))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = pos
    if rot: obj.rotation_euler = rot
    for face in mesh.polygons: face.use_smooth = True
    return finish(obj, name, mat)


def furniture(asset, pos, height, yaw=0, ratio=1):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(FURNITURE / (asset+".glb")))
    imported = set(bpy.data.objects)-before
    meshes = [obj for obj in imported if obj.type == "MESH"]
    bpy.context.view_layer.update()
    points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    lower = Vector(tuple(min(point[i] for point in points) for i in range(3)))
    upper = Vector(tuple(max(point[i] for point in points) for i in range(3)))
    origin = Vector(((lower.x+upper.x)/2, (lower.y+upper.y)/2, lower.z))
    transform = Matrix.Translation(Vector(pos)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(height/(upper.z-lower.z), 4) @ Matrix.Translation(-origin)
    matrices = {obj: obj.matrix_world.copy() for obj in meshes}
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in meshes:
        # Freeze the shipped pose, then keep the source UV independent of BakeUV.
        obj.data = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
        obj.modifiers.clear()
        obj.parent = None
        obj.matrix_world = transform @ matrices[obj]
        obj.data.uv_layers[0].name = "SourceUV"
        for mat in obj.data.materials:
            if not mat or not mat.use_nodes: continue
            native_materials.add(mat)
            uv = mat.node_tree.nodes.get("Furniture source UV") or mat.node_tree.nodes.new("ShaderNodeUVMap")
            uv.name = "Furniture source UV"
            uv.uv_map = "SourceUV"
            for node in list(mat.node_tree.nodes):
                if node.type == "UVMAP": node.uv_map = "SourceUV"
                if node.type == "NORMAL_MAP": node.uv_map = "SourceUV"
                if node.type == "TEX_IMAGE" and not node.inputs["Vector"].is_linked:
                    mat.node_tree.links.new(uv.outputs["UV"], node.inputs["Vector"])
        bpy.context.view_layer.objects.active = obj
        if ratio < 1:
            modifier = obj.modifiers.new("Web mesh reduction", "DECIMATE")
            modifier.ratio, modifier.use_collapse_triangulate = ratio, True
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        groups[current].append(obj)
    for obj in imported-set(meshes): bpy.data.objects.remove(obj, do_unlink=True)
    for image in bpy.data.images:
        if image.source == "FILE" and not image.packed_file: image.pack()
    return meshes


def line(name, points, mat, radius=.009, closed=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 1 if closed else 4 if radius < .004 else 5
    curve.bevel_depth, curve.bevel_resolution = radius, 1 if radius < .004 else 2
    s = curve.splines.new("BEZIER")
    s.bezier_points.add(len(points)-1)
    s.use_cyclic_u = closed
    for p, v in zip(s.bezier_points, points):
        p.co = v
        p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    o.select_set(False)
    return finish(o, name, mat)


def sheet(name, pos, size, surface=None, curl=.0015, angle=0):
    # A resting centre and a slightly lifted free corner, with actual paper thickness.
    w,h = size
    vertices,faces = [],[]
    for j in range(5):
        v = j/4
        for i in range(7):
            u = i/6
            lift = curl*max(0,(u-.66)/.34)**2*v*v
            vertices.append(((u-.5)*w,(v-.5)*h,lift))
    for j in range(4):
        for i in range(6):
            a=j*7+i
            faces.append((a,a+1,a+8,a+7))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.location=pos
    obj.rotation_euler.z=math.radians(angle)
    finish(obj,name,printed if surface else paper)
    if surface:
        mesh.materials.append(paper)
        uv=mesh.uv_layers.new(name="DetailUV")
        x,y,pw,ph=details["surfaces"][surface]
        for loop in mesh.loops:
            point=mesh.vertices[loop.vertex_index].co
            uv.data[loop.index].uv=((x+pw*(point.x/w+.5))/4096,1-(y+ph*(.5-point.y/h))/4096)
    bpy.context.view_layer.objects.active=obj
    thick=obj.modifiers.new("Paper edge", "SOLIDIFY")
    thick.thickness,thick.offset=.00018,-1
    if surface: thick.material_offset=thick.material_offset_rim=1
    bpy.ops.object.modifier_apply(modifier=thick.name)
    if surface:
        attr=obj.data.attributes.new("detail_surface","INT","FACE")
        for face in obj.data.polygons:
            if face.material_index==0: attr.data[face.index].value=detail_ids.index(surface)+1
    return obj


def cushion(name, pos, size, mat, rot=None):
    w,d,h=size
    radius=min(w,d)*.13
    outline=[]
    for cx,cy,start in [(w/2-radius,d/2-radius,0),(-w/2+radius,d/2-radius,90),
                        (-w/2+radius,-d/2+radius,180),(w/2-radius,-d/2+radius,270)]:
        for i in range(5):
            a=math.radians(start+i*90/4)
            outline.append((cx+radius*math.cos(a),cy+radius*math.sin(a)))
    vertices=[(x*scale,y*scale,z) for scale,z in [(.94,-h/2),(1,-h*.2),(1,h*.2),(.94,h/2)] for x,y in outline]
    count=len(outline)
    faces=[tuple(reversed(range(count))),tuple(range(3*count,4*count))]
    for k in range(3):
        for i in range(count):
            j=(i+1)%count
            faces.append((k*count+i,k*count+j,(k+1)*count+j,(k+1)*count+i))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    for face in mesh.polygons: face.use_smooth=face.index>1
    start=len(groups[current])
    finish(obj,name,mat)
    seam=line(name+" sewn piping",[(x*.98,y*.98,h*.30) for x,y in outline],mat,.0012,closed=True)
    rotation=Matrix.Identity(4) if rot is None else rot.to_4x4()
    for part in groups[current][start:]: part.matrix_world=Matrix.Translation(Vector(pos))@rotation@part.matrix_world
    return obj


def text(name, body, pos, size, mat, rot=(math.pi/2, 0, 0)):
    c = bpy.data.curves.new(name, "FONT")
    c.body, c.size, c.extrude = body, size, 0
    c.resolution_u = 3
    o = bpy.data.objects.new(name, c)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = pos, rot
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    return finish(o, name, mat)


def anchor(name, pos):
    o = bpy.data.objects.new("anchor_" + name, None)
    bpy.context.collection.objects.link(o)
    o.location = pos


def detail_plane(name, pos, size, surface, display=False, rot=(math.pi/2, 0, 0)):
    w, h = size
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(-w/2,-h/2,0),(w/2,-h/2,0),(w/2,h/2,0),(-w/2,h/2,0)], [], [(0,1,2,3)])
    uv = mesh.uv_layers.new(name="DetailUV")
    x,y,pw,ph = details["surfaces"][surface]
    if surface.startswith("key-"): ph=56
    for loop,coord in zip(uv.data,[(x/4096,1-(y+ph)/4096),((x+pw)/4096,1-(y+ph)/4096),((x+pw)/4096,1-y/4096),(x/4096,1-y/4096)]):
        loop.uv = coord
    mesh.attributes.new("detail_surface", "INT", "FACE").data[0].value = detail_ids.index(surface)+1
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location, obj.rotation_euler = pos, rot
    return finish(obj, name, lcd if display else printed)


def transform_objects(objects, pivot, degrees, axis="Z", support=None, offset=(0,0,0)):
    centre = Vector(pivot)
    transform = Matrix.Translation(Vector(offset)+centre) @ Matrix.Rotation(math.radians(degrees), 4, axis) @ Matrix.Translation(-centre)
    bpy.context.view_layer.update()
    for obj in objects:
        obj.matrix_world = transform @ obj.matrix_world
    if support is not None:
        bottom=min((obj.matrix_world@Vector(corner)).z for obj in objects if obj.type=="MESH" for corner in obj.bound_box)
        for obj in objects: obj.matrix_world.translation.z += support-bottom


def keycap(name, pos, width, depth, height, mat, surface):
    # Tapered skirts, rounded shoulders and a shallow dished top at 19.05 mm pitch.
    x,y,z = pos
    rings = [(width/2,depth/2,0), (width/2,depth/2,height*.32),
             (width/2-.0018,depth/2-.0018,height),
             (width/2-.003,depth/2-.003,height-.00055)]
    verts = [(x+sx*w,y+sy*d,z+h) for w,d,h in rings for sx,sy in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    faces = [(3,2,1,0)]
    for ring in range(3):
        for side in range(4):
            a,b = ring*4+side,ring*4+(side+1)%4
            faces.append((a,b,b+4,a+4))
    faces.append((12,13,14,15))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    uv=mesh.uv_layers.new(name="DetailUV")
    attr=mesh.attributes.new("detail_surface","INT","FACE")
    tx,ty,tw,th=details["surfaces"][surface]
    for face in mesh.polygons:
        attr.data[face.index].value=detail_ids.index(surface)+1
        tone=0 if face.index<5 else 1 if face.index<9 else 2 if face.index<13 else 3
        for i in face.loop_indices:
            uv.data[i].uv=((tx+tone*16+8)/4096,1-(ty+60)/4096)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj,name,mat)
    patch = min(depth-.006, width-.006)
    detail_plane(name+" legend", (x-width/2+.003+patch/2,y,z+height-.00050), (patch,patch), surface, rot=(0,0,0))


def volume(index, pos, thickness=.035, depth=.225, height=.27, angle=0, lean=0, stacked=False):
    item = details["books"][index]
    color = tuple(((int(item["color"][i:i+2],16)/255+.055)/1.055)**2.4 for i in [1,3,5])
    cloth = material(item["title"]+" bookcloth", color, .88, 550)
    start = len(groups[current])
    # Local book origin is the centre of its lower edge; spine faces -Y.
    for side in [-1,1]:
        box(item["title"]+" cover",(side*(thickness/2-.0012),0,height/2),(.0024,depth,height),cloth,.0007)
    box(item["title"]+" recessed page block",(0,.003,height/2),(thickness-.006,depth-.012,height-.008),page_edge,.001)
    box(item["title"]+" bound spine",(0,-depth/2+.003,height/2),(thickness,.006,height),cloth,.002)
    detail_plane(item["title"]+" spine title",(0,-depth/2-.00005,height/2),(thickness-.001,height-.002),item["id"])
    # Small grooves where the covers hinge; endpaper remains visible from above.
    for side in [-1,1]:
        box("Spine hinge",(side*(thickness/2-.002),-depth/2-.00015,height/2),(.00055,.0003,height-.009),cloth,0)
    for z in [.004,height-.004]:
        cylinder("Woven binding headband",(0,-depth/2+.006,z),.0012,thickness-.008,paper,8,(0,math.pi/2,0))
    objects = groups[current][start:]
    rotation = Matrix.Rotation(math.radians(angle),4,"Z") @ Matrix.Rotation(math.radians(90 if stacked else lean),4,"Y")
    if stacked:
        # Lay the closed book on its cover, with its bottom no lower than pos.z.
        offset = Vector(pos)+Vector((0,0,thickness/2))-rotation @ Vector((0,0,height/2))
    else:
        offset = Vector((pos[0],pos[1],pos[2]+abs(math.sin(math.radians(lean)))*thickness/2))
    bpy.context.view_layer.update()
    for obj in objects:
        obj.matrix_world = Matrix.Translation(offset) @ rotation @ obj.matrix_world


def monitor(name, pos, width, height, surface, tilt):
    x,y,z = pos
    start = len(groups[current])
    box(name+" thin front bezel",(x,y,z),(width,.013,height),ink,.002)
    box(name+" tapered rear housing",(x,y+.011,z),(width-.032,.023,height-.032),plastic,.009)
    box(name+" rear centre enclosure",(x,y+.027,z-.022),(width*.54,.018,height*.65),plastic,.006)
    detail_plane(name+" LCD",(x,y-.0071,z+.002),(width-.013,height-.022),surface,True)
    box(name+" lower chin",(x,y-.0073,z-height/2+.005),(width-.008,.0014,.007),ink,.001)
    cylinder(name+" power indicator",(x+width/2-.018,y-.0084,z-height/2+.006),.0011,.0005,blue_light,8,(math.pi/2,0,0))
    box(name+" rear VESA plate",(x,y+.043,z-.015),(.08,.011,.08),ink,.003)
    cylinder(name+" tilt hinge",(x,y+.045,z-.022),.019,.085,ink,16,(0,math.pi/2,0))
    for i in range(12):
        box(name+" rear cooling slot",(x-.084+i*.015,y+.037,z+height*.24),(.008,.001,.016),rubber,.001)
    for i in range(3):
        box(name+" rear connector",(x-.031+i*.025,y+.041,z-height*.26),(.018,.004,.007),rubber,.001)
    for sx in [-1,1]:
        for sz in [-1,1]:
            cylinder(name+" VESA fixing",(x+sx*.029,y+.049,z-.015+sz*.029),.0022,.0015,chrome,8,(math.pi/2,0,0))
    cylinder(name+" tactile power button",(x+width/2-.035,y,z-height/2-.001),.003,.0018,plastic,12)
    transform_objects(groups[current][start:],(x,y,z),tilt,"X")


# Staggered board joints are baked into one continuous floor, without thin edge meshes.
floor = box("Pale oak floor", (0, -.15, -.022), (4.5, 4.5, .04), oak, 0)
uv = floor.data.uv_layers.new(name="SourceUV")
for loop in floor.data.loops:
    point = floor.matrix_world @ floor.data.vertices[loop.vertex_index].co
    uv.data[loop.index].uv = (point.x/1.7, point.y/1.7)
current = "wall_back"
# A single manifold wall around the existing opening: no bevels between wall panels.
outline = [(-3.5, 0), (3.5, 0), (3.5, 3.25), (-3.5, 3.25),
           (-1.70, 1.28), (-.28, 1.28), (-.28, 2.56), (-1.70, 2.56)]
vertices = [(x, y, z) for y in [1.59, 1.71] for x, z in outline]
faces = []
for i in range(4):
    j = (i+1) % 4
    faces.extend([(i, j, j+4, i+4), (i+8, i+12, j+12, j+8),
                  (i, i+8, j+8, j), (i+4, j+4, j+12, i+12)])
mesh = bpy.data.meshes.new("Continuous window wall")
mesh.from_pydata(vertices, [], faces)
mesh.update()
back_wall = bpy.data.objects.new("Continuous window wall", mesh)
bpy.context.collection.objects.link(back_wall)
finish(back_wall, "Continuous window wall", wall)
for x in [-1.70, -.99, -.28]:
    box("Rear window mullion", (x,1.64,1.92), (.025,.06,1.30), ink, .001)
for z in [1.28,2.56]:
    box("Rear window rail", (-.99,1.64,z), (1.44,.06,.025), ink, .001)
box("Rear window sill", (-.99,1.57,1.267), (1.54,.26,.025), cream, .002)
for x in [-1.677,-1.013,-.967,-.303]:
    box("Rear glazing rubber gasket",(x,1.603,1.92),(.006,.006,1.244),rubber,.0007)
for z in [1.304,2.536]:
    box("Rear glazing horizontal gasket",(-.99,1.603,z),(1.377,.006,.006),rubber,.0007)
box("Window handle backplate",(-.959,1.598,1.77),(.020,.007,.060),gold,.002)
line("Window latch handle",[(-.959,1.592,1.785),(-.959,1.565,1.785),(-.959,1.565,1.735)],gold,.004)
for z in [1.51,2.34]:
    cylinder("Window hinge knuckle",(-1.678,1.604,z),.005,.045,gold,12)
box("Rear window sky", (-.99,1.77,1.92), (1.4,.005,1.26), glass, 0)
box("Back skirting", (0, 1.572, .055), (7, .03, .11), cream, .001)
current = "wall_left"
box("Window wall lower", (-2.22, -.1, .43), (.12, 3.5, .86), wall, .002)
box("Window wall upper", (-2.22, -.1, 2.9), (.12, 3.5, .2), wall, .002)
for y in [-1.72, 1.52]:
    box("Window wall return", (-2.22, y, 1.83), (.12, .26, 1.94), wall, .002)
for y in [-1.55, -.12, 1.34]:
    box("Window mullion", (-2.20, y, 1.8), (.065, .045, 1.86), ink, .002)
for z in [.88, 2.72]:
    box("Window horizontal frame", (-2.20, -.1, z), (.07, 2.96, .055), ink, .002)
box("Window sill", (-2.10, -.1, .86), (.31, 3.03, .035), cream, .002)
for y in [-1.51,-.16,-.08,1.30]:
    box("Side glazing seal",(-2.162,y,1.8),(.005,.006,1.76),rubber,.0007)
for z in [.916,2.684]:
    box("Side glazing sill seal",(-2.162,-.1,z),(.005,2.81,.007),rubber,.0007)
# Exterior glazing is outside the light opening, avoiding a solid wall in the bake.
box("Distant sky", (-2.36, -.1, 1.8), (.008, 2.93, 1.78), glass, 0)
current="room"

# A 2.05 m desk, 74 cm high, thin walnut surface and steel frame.
desk_start=len(groups[current])
box("Walnut desktop", (-.22, .50, .722), (2.05, .83, .036), wood, .006)
for x in [-1.16, .70]:
    for y in [.16, .84]:
        box("Steel desk leg", (x,y,.35), (.032,.032,.70), ink, .002)
        box("Adjustable rubber foot", (x,y,.013), (.039,.039,.026), rubber, .002)
        cylinder("Desk levelling thread",(x,y,.030),.007,.014,chrome,10)
        cylinder("Frame bolt cap",(x,y-.018,.659),.0035,.002,chrome,10,(math.pi/2,0,0))
box("Underdesk cable tray", (-.15,.80,.645), (1.32,.12,.045), ink, .003)
box("Desk rear brace", (-.22,.82,.665), (1.87,.028,.035), ink, .002)
box("Steel front bearer", (-.22,.18,.695), (1.90,.035,.025), ink, .003)
for x in [-1.16,.70]:
    box("Steel end bearer", (x,.50,.695), (.035,.68,.025), ink, .003)
for x in [-.92,.49]:
    for y in [.22,.76]:
        box("Desktop mounting cleat",(x,y,.693),(.08,.035,.021),ink,.002)
        cylinder("Desktop mounting screw",(x,y,.681),.003,.003,chrome,8)
box("Cable tray return lip",(-.15,.863,.655),(1.32,.006,.030),ink,.001)
for x in [-.59,-.27,.05,.37]:
    box("Cable tray vent",(x,.798,.621),(.15,.055,.001),plastic,.001)
desk_parts=groups[current][desk_start:]
mat_start=len(groups[current])
box("Felt desk mat", (-.22,.38,.744), (.80,.42,.004), felt, .005)
line("Desk mat stitched edge",[(-.607,.177,.7462),(.167,.177,.7462),(.174,.184,.7462),(.174,.576,.7462),(.167,.583,.7462),(-.607,.583,.7462),(-.614,.576,.7462),(-.614,.184,.7462)],felt,.00055,closed=True)
mat_parts=groups[current][mat_start:]
riser_start=len(groups[current])
box("Laptop riser top", (-.12,.65,.892), (.39,.28,.014), ink, .004)
for x in [-.285,.045]:
    line("Bent riser support",[(x,.665,.747),(x,.752,.747),(x,.768,.764),(x,.738,.884)],ink,.007)
    for y in [.67,.75]:
        box("Riser silicone foot",(x,y,.742),(.025,.022,.004),rubber,.001)
        box("Riser top contact pad",(x,y,.902),(.03,.026,.006),rubber,.001)
    box("Riser front retaining lip",(x,.516,.903),(.035,.008,.016),ink,.002)
riser_parts=groups[current][riser_start:]

current="iris"
box("Laptop aluminium base", (-.12,.53,.912), (.355,.247,.014), cream, .004)
panel_start=len(groups[current])
box("Laptop display back",(-.12,.667,1.047),(.356,.009,.237),ink,.003)
detail_plane("Iris workspace LCD",(-.12,.6618,1.048),(.338,.211),"iris",True)
cylinder("Laptop webcam",(-.12,.6614,1.160),.0018,.0005,rubber,10,(math.pi/2,0,0))
transform_objects(groups[current][panel_start:],(-.12,.667,.929),-12,"X")
cylinder("Laptop display hinge",(-.12,.652,.925),.006,.31,ink,20,(0,math.pi/2,0))
box("Laptop keyboard recess",(-.12,.565,.9195),(.307,.114,.001),rubber,.002)
for key in details["keys"]:
    if not key["laptop"]: continue
    pitch=.0200
    x=-.27+(key["x"]+key["units"]/2)*pitch
    y=.516+key["row"]*.017
    keycap("Laptop "+(key["label"] or "Space"),(x,y,.9198),key["units"]*pitch-.0024,.0146,.0018,key_dark,key["surface"])
box("Trackpad inset",(-.12,.453,.9197),(.116,.068,.001),ink,.002)
box("Glass trackpad",(-.12,.453,.9204),(.114,.066,.0006),cream,.002)
box("Laptop lower case seam",(-.12,.53,.9058),(.345,.236,.0012),plastic,.001)
for x in [-.2982,.0582]:
    for i in range(2):
        box("USB-C port recess",(x,.505+i*.040,.912),(.0018,.016,.005),plastic,.001)
        box("USB-C inner tongue",(x,.505+i*.040,.912),(.0022,.011,.0012),gold,.0003)
for x in [-.265,.025]:
    for y in [.435,.625]:
        cylinder("Laptop case screw",(x,y,.9044),.0014,.001,chrome,8)
for side in [-1,1]:
    for i in range(12):
        box("Laptop speaker perforation",(-.12+side*.162,.517+i*.0075,.9199),(.0026,.003,.0003),rubber,.0004)
anchor("iris",(-.12,.64,1.18))

current="topp"
o=lathe("Portrait weighted base", (.40,.68,.741), [(0,0),(.102,0),(.114,.003),(.115,.008),(.105,.013),(.04,.016),(0,.016)], ink)
o.scale.y=.72
box("Portrait stand", (.40,.79,.944), (.024,.026,.39), ink)
monitor("Portrait monitor",(.40,.74,1.105),.303,.527,"topp",-5)
anchor("topp",(.40,.71,1.40))

current="competitions"
o=lathe("Landscape weighted base",(-.79,.60,.741),[(0,0),(.102,0),(.114,.003),(.115,.008),(.105,.013),(.04,.016),(0,.016)],ink)
o.scale.y=.72
box("Landscape stand",(-.79,.69,.93),(.028,.028,.36),ink)
monitor("Landscape monitor",(-.79,.64,1.048),.61,.356,"campus",-6)
anchor("competitions",(-.79,.62,1.255))

current="rumor"
for i in range(5):
    sheet("A4 working manuscript",(-.46+i*.001,.302-i*.001,.7463+i*.00022),(.297,.210),
          "manuscript" if i==4 else None,curl=.0018+i*.0003,angle=[-2.8,-.8,1.5,-1.7,.8][i])
anchor("rumor",(-.46,.28,.79))
current="room"
pencil_start=len(groups[current])
cylinder("Pencil hexagonal barrel",(0,0,.077),.0034,.123,ink,6)
cylinder("Pencil knurled grip",(0,0,.020),.0042,.027,gold,16)
lathe("Pencil conical nose",(0,0,0),[(.0008,0),(.0042,.012),(.0042,.017)],gold,16)
cylinder("Exposed graphite",(0,0,-.0014),.00045,.0028,graphite,8)
cylinder("Pencil push button",(0,0,.143),.0028,.010,gold,12)
line("Pencil pocket clip",[(.003,0,.14),(.005,0,.135),(.005,0,.108)],chrome,.00065)
pencil_parts=groups[current][pencil_start:]
for part in pencil_parts: part.matrix_world=Matrix.Translation(Vector((-.23,.105,.7446)))@Matrix.Rotation(math.pi/2,4,"Y")@part.matrix_world
keyboard_start=len(groups[current])
box("Keyboard aluminium lower case",(-.07,.383,.754),(.368,.145,.016),cream,.0025)
box("Keyboard case seam",(-.07,.383,.7625),(.366,.143,.0012),ink,.002)
box("Keyboard switch plate",(-.07,.383,.764),(.355,.132,.002),rubber,.002)
for key in details["keys"]:
    if key["laptop"]: continue
    pitch=.01905
    x=-.246+(key["x"]+key["units"]/2)*pitch
    y=.325+key["row"]*pitch+(0.009 if key["row"]==5 else 0)
    height=.008+key["row"]*.00065
    mat = key_ivory
    keycap("PBT "+(key["label"] or "Space"),(x,y,.765),key["units"]*pitch-.0016,.01745,height,mat,key["surface"])
    if key["label"] in ["F","J"]:
        box("Home row tactile bar",(x,y-.004,.765+height+.0001),(.004,.0008,.0005),key_ivory,.0002)
for x in [.050,.061,.072]:
    cylinder("Keyboard status LED",(x,.404,.766),.0011,.0006,blue_light,8)
box("Keyboard USB socket",(-.16,.456,.758),(.009,.001,.0038),ink,.001)
for x in [-.211,.069]:
    box("Keyboard rear foot inset",(x,.433,.750),(.028,.018,.005),plastic,.001)
    cylinder("Keyboard underside fixing",(x,.342,.747),.002,.0012,chrome,8)
keyboard_parts=groups[current][keyboard_start:]
mouse_start=len(groups[current])
o=ball("Contoured mouse shell",(.247,.35,.767),1,cream,32,16)
for vertex in o.data.vertices:
    vertex.co.x *= 1-.12*max(vertex.co.y,0)
    vertex.co.z = max(vertex.co.z,-.82)
o.scale=(.031,.055,.019)
line("Mouse button split",[(.247,.365,.785),(.247,.389,.780)],ink,.00045)
cylinder("Mouse scroll wheel",(.247,.373,.785),.0055,.006,rubber,24,(0,math.pi/2,0))
box("Mouse lower shell",(.247,.35,.749),(.049,.088,.005),plastic,.006)
for x in [.230,.264]:
    box("Mouse PTFE glide",(x,.326,.7465),(.010,.018,.001),paper,.002)
box("Mouse rear glide",(.247,.384,.7465),(.027,.012,.001),paper,.002)
line("Mouse thumb seam",[(.219,.332,.762),(.219,.350,.765),(.222,.366,.768)],plastic,.00045)
mouse_parts=groups[current][mouse_start:]
monitor_cables={}
for name,x,port in [("iris",-.12,"USB-C port recess"),("topp",.40,"Portrait monitor rear connector"),("competitions",-.79,"Landscape monitor rear connector")]:
    point=bpy.data.objects[port].matrix_world.translation.copy()
    monitor_cables[name]=line("Monitor cable",[point,(point.x-.015,point.y+.025,point.z),
        (x-.04,.86,.75),(x-.04,.945,.745),(x-.02,.96,.69),(x+.05,.87,.645)],rubber,.0025)
keyboard_parts.append(line("Keyboard cable",[(-.16,.456,.758),(-.16,.51,.756),(-.23,.53,.752),(-.36,.79,.746)],rubber,.002))

# CC0 furniture carries actual joinery, upholstery folds, springs and hinges.
# The authored clamp extends 6.3 cm below its desktop mounting plane.
task_lamp_parts=furniture("desk_lamp_arm_01", (-1.02,.78,.678), .64, math.pi/2, .48)
work_chair_parts=furniture("modern_arm_chair_01", (-1.46,-.18,0), .88, math.pi)

# Open archive at the right, whiteboard above it: an active research wall.
archive_start=len(groups[current])
for x in [1.07,1.81]: box("Archive upright",(x,1.18,.57),(.018,.43,1.14),wood,.0015)
for z in [.10,.45,.82,1.14]: box("Archive shelf",(1.44,1.18,z),(.758,.418,.018),wood,.0015)
box("Recessed archive back",(1.44,1.386,.57),(.722,.009,1.10),wood,.001)
box("Archive toe plinth",(1.44,1.21,.058),(.68,.33,.074),ink,.002)
for x in [1.086,1.794]:
    for z in [.441,.811,1.131]:
        for y in [1.05,1.30]:
            cylinder("Shelf support pin",(x,y,z),.0026,.010,chrome,8,(0,math.pi/2,0))
archive_frame=groups[current][archive_start:]
current="gudhi"
for x in [1.224,1.296]:
    box("Algorithm binder cloth cover",(x,1.17,.624),(.003,.295,.316),blue,.0008)
box("Algorithm binder recessed pages",(1.26,1.174,.624),(.064,.278,.304),page_edge,.001)
box("Algorithm binder spine",(1.26,1.025,.624),(.075,.005,.316),blue,.002)
box("Binder paper insert",(1.26,1.017,.663),(.050,.002,.13),paper,.001)
text("GUDHI label","GUDHI",(1.237,1.014,.697),.013,graphite)
for z in [.625,.609]: box("Folio rule",(1.26,1.013,z),(.035,.001,.002),graphite,0)
cylinder("Binder finger hole",(1.26,1.011,.526),.010,.003,ink,16,(math.pi/2,0,0))
lathe("Binder finger-hole ferrule",(1.26,1.009,.526),[(.010,0),(.0115,0),(.0115,.0015),(.010,.0015)],chrome,20,(math.pi/2,0,0))
for z in [.554,.723]:
    cylinder("Binder spine rivet",(1.26,1.010,z),.002,.0016,chrome,8,(math.pi/2,0,0))
anchor("gudhi",(1.26,.96,.67))
current="animeko"
box("Vision archive box",(1.57,1.17,.597),(.27,.295,.257),cream,.003)
box("Archive lid",(1.57,1.17,.730),(.278,.304,.019),cream,.002)
box("Archive label frame",(1.57,1.016,.623),(.176,.004,.075),ink,.001)
box("Archive paper label",(1.57,1.012,.623),(.16,.002,.063),paper,.001)
text("Animeko label","ANIMEKO",(1.503,1.009,.630),.022,graphite)
text("Vision subtitle","VISION / CNN",(1.505,1.009,.608),.010,graphite)
for x in [1.442,1.698]:
    box("Archive folded lid seam",(x,1.17,.719),(.003,.294,.014),paper,.0006)
for x in [1.45,1.69]:
    for y in [1.04,1.30]:
        box("Archive reinforced corner",(x,y,.48),(.018,.016,.025),gold,.001)
anchor("animeko",(1.57,1.005,.78))
current="room"
# A populated reference library: distinct bindings, inset paper and readable spines.
archive_books_start=len(groups[current])
cursor=1.135
for i in range(9):
    thickness=.036+(i%3)*.009
    if i==6: cursor+=.085
    if i==8: cursor+=.035
    volume(i,(cursor+thickness/2,1.17+(i%3-1)*.012,.109),thickness,.23+(i%2)*.025,.245+(i%4)*.012,
           angle=[.2,-.3,.4,-.2,.3,0,-.4,.2,-.3][i],lean=[0,.6,0,-.5,0,.4,0,0,-7][i])
    cursor+=thickness+.003
for x in [1.126,1.74]:
    box("Steel library bookend",(x,1.18,.205),(.004,.20,.18),ink,.001)
    box("Bookend foot",(x+(.025 if x<1.3 else -.025),1.18,.116),(.052,.20,.002),ink,.0005)
stack_z=.829
for i in range(3):
    thickness=.025+i*.007
    volume(9+i,(1.28+(i-1)*.004,1.175+(i%2)*.009,stack_z),thickness,.24,.28-i*.012,angle=[-4,2,-1.5][i],stacked=True)
    stack_z += thickness+.001
for i in range(4):
    volume(12+i,(1.51+i*.066,1.18+(i%2)*.008,.829),.036+(i%2)*.008,.235,.255-i*.014,angle=[-1,1.7,-.8,1.2][i],lean=4 if i==3 else 0)
# A slim working volume beside the two existing contribution archives.
volume(16,(1.12,1.17,.459),.037,.252,.30,lean=-.5)
archive_parts=archive_frame+groups[current][archive_books_start:]

# Whiteboard is fixed to the back wall and fades together with that wall.
current="wall_back"
for x in [.379,1.861]:
    box("Whiteboard side extrusion",(x,1.555,1.88),(.018,.030,.88),gold,.003)
for z in [1.449,2.311]:
    box("Whiteboard horizontal extrusion",(1.12,1.555,z),(1.464,.030,.018),gold,.003)
for x in [.388,1.852]:
    for z in [1.458,2.302]:
        box("Whiteboard corner cap",(x,1.538,z),(.023,.007,.023),cream,.003)
        cylinder("Whiteboard fixing",(x,1.532,z),.002,.002,chrome,8,(math.pi/2,0,0))
box("Whiteboard enamel",(1.12,1.543,1.88),(1.463,.008,.841),paper,.003)
box("Marker tray",(1.12,1.505,1.428),(1.18,.08,.018),cream,.002)
box("Tray retaining lip",(1.12,1.463,1.439),(1.18,.006,.024),gold,.001)
for x in [.533,1.707]:
    box("Tray end cap",(x,1.505,1.437),(.012,.086,.034),plastic,.002)
detail_plane("Homology operator working board",(1.12,1.5385,1.88),(1.438,.817),"whiteboard")
for i,m in enumerate([graphite,blue,pink]):
    x=.70+i*.20
    start=len(groups[current])
    cylinder("Marker barrel",(x+.065,1.495,1.443),.006,.102,cream,16,(0,math.pi/2,0))
    cylinder("Marker coloured cap",(x+.120,1.495,1.443),.0065,.025,m,16,(0,math.pi/2,0))
    cylinder("Marker end plug",(x+.009,1.495,1.443),.006,.010,m,12,(0,math.pi/2,0))
    transform_objects(groups[current][start:],(x,1.495,1.443),[3,-5,7][i])
box("Whiteboard eraser felt",(1.52,1.496,1.444),(.105,.040,.012),felt,.003)
box("Whiteboard eraser grip",(1.52,1.496,1.457),(.100,.038,.018),plastic,.004)
for x in [1.49,1.505,1.52,1.535,1.55]:
    box("Eraser grip rib",(x,1.496,1.467),(.004,.034,.003),plastic,.001)
current="notes"
box("Open notebook cloth cover",(.48,.20,.748),(.29,.21,.007),blue,.002)
for side in [-1,1]:
    samples=17
    vertices=[]
    for i in range(samples):
        t=i/(samples-1)
        x=.48+side*(.003+.137*t)
        z=.755+.010*math.sin(math.pi*t)
        vertices.extend([(x,.103,z),(x,.297,z),(x,.103,.752),(x,.297,.752)])
    faces=[(4*i,4*i+4,4*i+5,4*i+1) for i in range(samples-1)]
    for i in range(samples-1):
        a,b=4*i,4*i+4
        faces.extend([(a+2,a+3,b+3,b+2),(a+2,b+2,b,a),(a+1,b+1,b+3,a+3)])
    faces.extend([(0,1,3,2),(4*samples-2,4*samples-1,4*samples-3,4*samples-4)])
    if side<0: faces=[tuple(reversed(face)) for face in faces]
    mesh=bpy.data.meshes.new("Arched notebook pages")
    mesh.from_pydata(vertices,[],faces)
    obj=bpy.data.objects.new("Arched notebook pages",mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj,"Arched notebook pages",paper)
    mesh.materials.append(page_edge)
    mesh.materials.append(printed)
    detail_uv = mesh.uv_layers.new(name="DetailUV")
    detail_attr = mesh.attributes.new("detail_surface", "INT", "FACE")
    surface = "notes-left" if side < 0 else "notes-right"
    tx,ty,tw,th = details["surfaces"][surface]
    for face in mesh.polygons:
        top = face.index < samples-1
        face.material_index=2 if top else 1
        face.use_smooth=face.index<samples-1
        if top:
            detail_attr.data[face.index].value = detail_ids.index(surface)+1
            for loop in face.loop_indices:
                point = mesh.vertices[mesh.loops[loop].vertex_index].co
                u = (point.x-(.48-.140))/.137 if side<0 else (point.x-.483)/.137
                v = (point.y-.103)/.194
                detail_uv.data[loop].uv = ((tx+tw*u)/4096, 1-(ty+th*(1-v))/4096)
line("Notebook ribbon",[(.48,.29,.759),(.48,.10,.758),(.50,.07,.747)],pink,.0013)
line("Notebook sewn gutter",[(.48,.107,.756),(.48,.20,.755),(.48,.289,.756)],paper,.0006)
for y in [.115,.282]:
    line("Notebook endpaper fold",[(.344,y,.754),(.40,y,.755),(.476,y,.754)],page_edge,.00045)
anchor("notes",(.49,.15,.79))
transform_objects(groups[current]+[bpy.data.objects["anchor_notes"]],(.48,.20,.748),-6)

# Blender preview and placement proxy. The --model pass in encode-project-room.mjs
# builds the final headset in this base's local frame and preserves its anchor.
current="headphones"
lathe("Headphone weighted base",(.71,.49,.741),[(0,0),(.058,0),(.068,.003),(.068,.009),(.060,.015),(.015,.017),(0,.017)],ink)
line("Headphone stand",[(.71,.49,.765),(.71,.49,1.075)],gold,.009)
box("Headphone saddle",(.71,.49,1.079),(.10,.038,.021),rubber,.007)
headphone_band_start=len(groups[current])
line("Headphone spring band",[(.616,.475,.949),(.612,.475,1.03),(.71,.475,1.112),(.808,.475,1.03),(.804,.475,.949)],ink,.012)
line("Headband stitched underside",[(.619,.475,1.004),(.65,.475,1.078),(.71,.475,1.096),(.77,.475,1.078),(.801,.475,1.004)],blue,.006)
for x,side in [(.62,-1),(.80,1)]:
    profile=[(.035+.011*math.cos(i*math.tau/12),.012*math.sin(i*math.tau/12)) for i in range(13)]
    o=lathe("Open memory foam ear pad",(x,.475,.945),profile,rubber,32,(0,side*math.pi/2,0))
    o.scale.x,o.scale.y=1.24,.88
    o=lathe("Moulded ear cup shell",(x+side*.013,.475,.945),[(0,-.008),(.037,-.008),(.043,-.003),(.045,.003),(.039,.010),(.024,.014),(0,.015)],plastic,40,(0,side*math.pi/2,0))
    o.scale.x,o.scale.y=1.24,.88
    line("Headphone swivel yoke",[(x+side*.018,.450,.980),(x+side*.026,.463,.998),(x+side*.018,.500,.980)],gold,.003)
    cylinder("Headphone yoke pivot",(x+side*.029,.475,.996),.004,.004,chrome,12,(0,math.pi/2,0))
headphone_band=groups[current][headphone_band_start:]
headphone_band.append(box("Headphone charging socket",(.827,.475,.914),(.003,.013,.004),rubber,.001))
anchor("headphones",(.71,.46,1.15))
current="anime"
for x in [1.562,1.778]:
    box("Picture frame stile",(x,1.22,1.294),(.014,.023,.29),wood,.002)
for z in [1.156,1.432]:
    box("Picture frame rail",(1.67,1.22,z),(.204,.023,.014),wood,.002)
box("Picture backing board",(1.67,1.229,1.294),(.205,.003,.265),page_edge,.001)
box("Picture mount",(1.67,1.206,1.311),(.209,.004,.27),paper,.001)
box("Picture image",(1.67,1.201,1.311),(.172,.001,.218),blue,0)
# Small original mountains and moon, no copyrighted or private source photograph.
line("Picture ridge",[(1.59,1.198,1.24),(1.64,1.198,1.35),(1.69,1.198,1.27),(1.73,1.198,1.31)],cream,.0014)
cylinder("Picture moon",(1.71,1.198,1.38),.015,.002,paper,24,(math.pi/2,0,0))
anchor("anime",(1.67,1.195,1.50))
for z in [1.20,1.37]:
    box("Picture backing retaining tab",(1.67,1.233,z),(.023,.002,.006),chrome,.0006)
for obj in groups[current]:
    if obj.name.startswith(("Picture mount","Picture image","Picture ridge","Picture moon")):
        obj.location.z-=.017
transform_objects(groups[current]+[bpy.data.objects["anchor_anime"]],(1.67,1.22,1.149),-7,"X",support=1.149)
hinge=groups[current][0].matrix_world@Vector((.108,.016,.066))
line("Picture folding easel",[hinge,(hinge.x,hinge.y+.065,1.153),(hinge.x,hinge.y+.048,1.153)],wood,.004)
current="room"
# A hollow glazed mug with a rolled rim, recessed drink and a rounded D handle.
mug_start=len(groups[current])
lathe("Hollow ceramic mug",(-.89,.23,.740),[(0,.003),(.025,.003),(.027,0),(.031,0),(.033,.005),(.034,.02),(.036,.102),(.0355,.109),(.034,.111),(.032,.110),(.0315,.103),(.029,.019),(.026,.012),(0,.012)],ceramic,56)
lathe("Recessed coffee meniscus",(-.89,.23,.840),[(.031,.0015),(.0305,0),(0,0)],coffee,48)
line("Rounded mug handle",[(-.923,.23,.826),(-.954,.23,.829),(-.967,.23,.810),(-.959,.23,.783),(-.923,.23,.778)],ceramic,.0055)
lathe("Porcelain unglazed foot ring",(-.89,.23,.740),[(.024,0),(.028,0),(.028,.003),(.024,.003)],paper,32)
mug_parts=groups[current][mug_start:]
printout_start=len(groups[current])
for i in range(7):
    sheet("Research printout",(-.98+(i%3-1)*.001,.43+i*.0006,.7404+i*.00020),(.18,.13),curl=.0012,angle=[-4,-2,1,-1,2,0,3][i])
printout_parts=groups[current][printout_start:]

# Side and rear areas reward a full orbit; they do not introduce new navigation.
current="room"
# Left reading shelf, just inside the side window, facing into the room.
reading_shelf_start=len(groups[current])
for y in [-1.62,-.96]:
    box("Reading shelf side",(-1.96,y,.66),(.31,.024,1.32),wood)
for z in [.08,.48,.88,1.32]:
    box("Reading shelf board",(-1.96,-1.29,z),(.32,.68,.024),wood)
box("Reading shelf back",(-2.115,-1.29,.66),(.018,.67,1.30),wood)
for z in [.48,.88,1.32]:
    for y in [-1.57,-1.01]:
        cylinder("Reading shelf recessed fixing",(-1.801,y,z-.025),.003,.002,chrome,8,(0,math.pi/2,0))
for row in range(3):
    cursor=-1.585
    for i in range(6):
        thickness=.035+(i%3)*.009
        if row==1 and i>=4:
            volume(17+row*6+i,(-1.95,-1.135,.493+(0 if i==4 else .045)),.044,.242,.255,angle=90,stacked=True)
        else:
            if i==5: cursor+=.045
            volume(17+row*6+i,(-1.96+(i%3-1)*.008,cursor+thickness/2,.092+row*.40),thickness,.242,.255+(i%3)*.026,angle=90+[-.3,.2,-.4,.3,0,-.3][i],lean=-7 if i==5 else 0)
            cursor+=thickness+.003
reading_shelf_parts=groups[current][reading_shelf_start:]
# Right-hand drawers and corkboard, visible from oblique and rear angles.
cabinet_start=len(groups[current])
furniture("drawer_cabinet", (1.73,.33,0), .82, 0, .52)
cabinet_top_start=len(groups[current])
volume(35,(1.70,.34,.766),.034,.24,.29,angle=7,stacked=True)
for i in range(3):
    sheet("Loose reading paper",(1.69+(i-1)*.002,.34,.8003+i*.00020),(.26,.20),curl=.002,angle=[4,-2,6][i])
cabinet_parts=groups[current][cabinet_start:]
cabinet_top_parts=groups[current][cabinet_top_start:]
current="wall_right"
# A low side partition keeps the opening view light; the near side fades on orbit.
box("Right wall",(2.22,-.12,1.5),(.12,3.54,3),wall,.002)
box("Right skirting",(2.142,-.12,.055),(.025,3.54,.11),cream,.001)
cork_start=len(groups[current])
for y in [-.769,.069]:
    box("Cork frame stile",(2.132,y,1.68),(.026,.022,.64),wood,.002)
for z in [1.371,1.989]:
    box("Cork frame rail",(2.132,-.35,z),(.026,.816,.022),wood,.002)
box("Cork board",(2.123,-.35,1.68),(.012,.816,.596),cork,.001)
for i in range(5):
    y=-.65+(i%3)*.21
    z=1.56+(i//3)*.20
    note=sheet("Pinned note",(2.115,y,z),(.16,.14),"pin-"+str(i),curl=.0024)
    note.rotation_euler=(math.pi/2,0,-math.pi/2)
    transform_objects([note],(2.115,y,z+.05),[-5,3,-2,6,-4][i],"X")
    cylinder("Pinned note tack stem",(2.112,y,z+.05),.0012,.008,chrome,8,(0,math.pi/2,0))
    ball("Note pin",(2.107,y,z+.05),.0045,blue,12,6)
for y in [-.74,.04]:
    cylinder("Cork frame mounting screw",(2.115,y,1.965),.0025,.002,chrome,8,(0,math.pi/2,0))
cork_parts=groups[current][cork_start:]
for y in [-.65,-.05]:
    box("Cork board wall spacer",(2.151,y,1.94),(.018,.025,.05),plastic,.001)
box("Wall socket cover",(2.143,.65,.31),(.014,.085,.085),cream,.004)
for y in [.628,.672]:
    box("Socket pin recess",(2.134,y,.315),(.002,.006,.013),plastic,.001)
cylinder("Socket earth recess",(2.132,.65,.337),.003,.002,plastic,10,(0,math.pi/2,0))
current="room"
# A reading seat and a standing lamp behind the initial observer's desk view.
reading_chair_start=len(groups[current])
cushion("Reading chair upholstered seat",(.93,-1.52,.455),(.45,.43,.095),blue)
cushion("Reading chair upholstered back",(.93,-1.73,.745),(.45,.365,.075),blue,Matrix.Rotation(math.radians(97),4,"X"))
for x in [.72,1.14]:
    for y in [-1.70,-1.34]:
        line("Reading chair tapered leg",[(x,y,.014),(x+(.012 if x<.93 else -.012),y,.40)],wood,.013)
        cylinder("Reading chair floor glide",(x,y,.005),.014,.010,rubber,12)
    line("Reading chair side stretcher",[(x,-1.70,.385),(x,-1.34,.385)],wood,.011)
    line("Reading chair back upright",[(x,-1.70,.38),(x,-1.77,.90)],wood,.012)
    cylinder("Reading chair exposed joint",(x,-1.347,.384),.004,.003,chrome,8,(math.pi/2,0,0))
reading_chair_parts=groups[current][reading_chair_start:]
reading_lamp_start=len(groups[current])
lathe("Reading lamp weighted foot",(1.56,-1.65,0),[(0,.006),(.125,.006),(.145,.010),(.145,.021),(.132,.029),(.027,.033),(0,.033)],ink,32)
line("Reading lamp stem",[(1.56,-1.65,.03),(1.56,-1.65,1.42)],gold,.009)
lathe("Reading lamp hollow tapered shade",(1.56,-1.65,1.40),[(.145,0),(.151,.005),(.108,.202),(.102,.207),(.096,.205),(.102,.195),(.142,.005),(.145,0)],cream,40)
lathe("Reading lamp socket",(1.56,-1.65,1.46),[(.015,0),(.020,.004),(.020,.045),(.014,.050)],plastic,16)
ball("Reading lamp opal bulb",(1.56,-1.65,1.438),.027,paper,16,8)
for angle in [0,math.tau/3,2*math.tau/3]:
    line("Shade support spider",[(1.56, -1.65,1.52),(1.56+.116*math.cos(angle),-1.65+.116*math.sin(angle),1.46)],gold,.0014)
line("Reading lamp power cord",[(1.64,-1.65,.017),(1.68,-1.69,.008),(1.67,-1.73,.008),(1.70,-1.73,.008)],rubber,.002)
box("Reading lamp cord switch",(1.688,-1.725,.012),(.025,.016,.015),plastic,.003)
reading_lamp_parts=groups[current][reading_lamp_start:]

# Arrange the work surface around the seated position, with separate paper and
# equipment areas. Floor-standing furniture remains level while facing the user.
# Each assembly carries its screens, printed faces, fasteners, cable and anchor.
transform_objects(mat_parts,(-.22,.38,.746),-1.5)
transform_objects(keyboard_parts,(-.07,.383,.746),17,offset=(-.23,-.043,0))
transform_objects(mouse_parts,(.247,.35,.746),-24,support=.746,offset=(-.227,-.09,0))
transform_objects(pencil_parts,(-.23,.105,.7446),-24,support=.740,offset=(.58,.055,0))
transform_objects(mug_parts,(-.89,.23,.740),-32,support=.740,offset=(-.20,.29,0))
transform_objects(printout_parts,(-.98,.43,.740),9,offset=(.19,.40,0))
for name,pivot,degrees,offset in [("competitions",(-.79,.64,.740),22,(.24,.02,0)),("topp",(.40,.74,.740),-30,(.20,.04,0))]:
    transform_objects(groups[name]+[bpy.data.objects["anchor_"+name]],pivot,degrees,support=.740,offset=offset)
    transform_objects([monitor_cables[name]],pivot,degrees,offset=offset)
transform_objects(groups["iris"]+riser_parts+[monitor_cables["iris"],bpy.data.objects["anchor_iris"]],(-.12,.65,.740),-10,offset=(.28,.03,0))
transform_objects(groups["rumor"]+[bpy.data.objects["anchor_rumor"]],(-.46,.30,.746),-13,support=.740,offset=(-.51,-.02,0))
transform_objects(groups["notes"]+[bpy.data.objects["anchor_notes"]],(.48,.20,.740),26,support=.740,offset=(.01,.13,0))
transform_objects(headphone_band,(.71,.475,1.105),-4,"X")
transform_objects(groups["headphones"]+[bpy.data.objects["anchor_headphones"]],(.71,.49,.740),-18,support=.76516,offset=(.89,-.22,0))
transform_objects(work_chair_parts,(-1.46,-.18,0),14,support=0,offset=(1.38,-.24,0))
transform_objects(groups["gudhi"]+[bpy.data.objects["anchor_gudhi"]],(1.26,1.17,.459),-6,"Y",support=.459)
transform_objects(groups["animeko"]+[bpy.data.objects["anchor_animeko"]],(1.57,1.17,.459),-8,support=.459)
transform_objects(groups["anime"]+[bpy.data.objects["anchor_anime"]],(1.67,1.22,1.149),-12)
archive_contents=archive_parts
for name in ["gudhi","animeko","anime"]:
    archive_contents=archive_contents+groups[name]+[bpy.data.objects["anchor_"+name]]
transform_objects(archive_contents,(1.44,1.18,0),1.2,offset=(.02,.15,0))
transform_objects(reading_shelf_parts,(-1.96,-1.29,0),1.4)
transform_objects(cabinet_top_parts,(1.70,.34,.766),0,offset=(.13,.04,0))
transform_objects(cabinet_parts+groups["headphones"]+[bpy.data.objects["anchor_headphones"]],(1.73,.33,0),-25,offset=(-.03,-.28,0))
transform_objects(cork_parts,(2.132,-.35,1.68),1.2,"X")
transform_objects(reading_chair_parts,(.93,-1.52,0),-3.5,support=0)
transform_objects(reading_lamp_parts,(1.56,-1.65,0),4,support=0)
desk_contents=desk_parts+mat_parts+riser_parts+keyboard_parts+mouse_parts+mug_parts+pencil_parts+printout_parts+task_lamp_parts+list(monitor_cables.values())
for name in ["iris","topp","competitions","rumor","notes"]:
    desk_contents=desk_contents+groups[name]+[bpy.data.objects["anchor_"+name]]
transform_objects(desk_contents,(-.22,.50,0),8)

# Join only by interaction group. Multi-material modelling remains editable.
meshes=[]
for name, objects in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.join()
    obj=bpy.context.object
    obj.name=name
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    meshes.append(obj)
scene=bpy.context.scene
scene.render.engine="CYCLES"
scene.cycles.samples=int(os.environ.get("ROOM_BAKE_SAMPLES", "32"))
scene.cycles.use_denoising=True
scene.render.bake.use_pass_direct=True
scene.render.bake.use_pass_indirect=True
scene.render.bake.use_pass_color=True
scene.render.bake.use_pass_diffuse=True
scene.render.bake.use_pass_glossy=False
scene.render.bake.use_pass_transmission=False
scene.render.bake.use_pass_emit=True
scene.render.bake.margin=6
bpy.ops.object.select_all(action="DESELECT")
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active=meshes[0]
for obj in meshes:
    layer = obj.data.uv_layers.new(name="BakeUV")
    obj.data.uv_layers.active = layer
    layer.active_render = True
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=1.15,island_margin=.003)
bpy.ops.object.mode_set(mode="OBJECT")
# Broad, almost uniform architecture needs fewer texels than furniture surfaces.
for obj in meshes:
    uv = obj.data.uv_layers["BakeUV"].data
    if obj.name.startswith("wall_"):
        for corner in uv: corner.uv *= .70
    else:
        for face in obj.data.polygons:
            if obj.data.materials[face.material_index] == oak and face.area > 1:
                centre = sum((uv[i].uv for i in face.loop_indices), Vector((0,0)))/len(face.loop_indices)
                for i in face.loop_indices: uv[i].uv = centre+(uv[i].uv-centre)*.55
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.context.scene.tool_settings.use_uv_select_sync=False
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True,scale=True,merge_overlap=False,margin_method="FRACTION",margin=.0025)
bpy.ops.object.mode_set(mode="OBJECT")


def area(name,pos,power,color,size,target):
    d=bpy.data.lights.new(name,"AREA")
    d.energy,d.color,d.shape,d.size=power,color,"DISK",size
    o=bpy.data.objects.new(name,d)
    scene.collection.objects.link(o)
    o.location=pos
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    return o


key=area("Window daylight",(-1.00,1.51,2.05),140,(1,.98,.94),1.25,(-.2,.0,.5))
fill=area("Room bounce",(0,-1.5,2.7),90,(.91,.95,1),2.5,(0,.5,.7))
lamp=area("Task lamp",(-.81,.77,1.268),1,(1,.72,.43),.20,(-.30,.26,.74))
screen=area("Screen spill",(-.45,.60,1.06),.35,(.57,.73,1),.48,(-.4,.1,.74))
scene.world.use_nodes=True
world=scene.world.node_tree.nodes.get("Background")
world.inputs["Color"].default_value=(.76,.83,.94,1)
world.inputs["Strength"].default_value=.30
# Emissive glazing and displays retain a little self-light in the dark bake.
for mat,power in [(glass,.85),(blue_light,.25),(screen_white,.50),(screen_dark,1.5)]:
    bsdf=mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Emission Color"].default_value=mat.diffuse_color
    bsdf.inputs["Emission Strength"].default_value=power

cam_data=bpy.data.cameras.new("Composition camera")
cam=bpy.data.objects.new("Composition camera",cam_data)
scene.collection.objects.link(cam)
scene.camera=cam
cam_data.lens=28
cam_data.sensor_fit="VERTICAL"
cam_data.sensor_height=24
cam.location=(-.62,-2.72,1.90)
target=Vector((.08,.50,1.06))
cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
scene.render.film_transparent=True
scene.render.resolution_x=1440
scene.render.resolution_y=1000
scene.render.resolution_percentage=100
scene.view_settings.view_transform="Standard"
scene.view_settings.look="None"
scene.view_settings.exposure=0
scene.view_settings.gamma=1
bpy.context.preferences.filepaths.save_version=0
# Save the source before replacing any procedural materials with the baked maps.
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE/"study.blend"),compress=True)

if os.environ.get("ROOM_PREVIEW_ONLY"):
    scene.cycles.samples = 24
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = str(ROOT / os.environ["ROOM_PREVIEW_ONLY"])
    bpy.ops.render.render(write_still=True)
    raise SystemExit(0)

# Transfer surface properties, without baking a view-dependent highlight into colour.
bpy.ops.object.select_all(action="DESELECT")
for obj in meshes: obj.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.duplicate()
bpy.ops.object.join()
bake_proxy = bpy.context.object
bake_proxy.name = "Surface transfer proxy"
for obj in meshes: obj.hide_render = True
originals = list(bake_proxy.data.materials)
surfaces = {mat: mat.node_tree.nodes.get("Material Output").inputs["Surface"].links[0].from_socket for mat in originals}
scene.render.bake.margin = 10
scene.cycles.samples = 16
artwork = np.array(detail_image.pixels[:], dtype=np.float32).reshape(4096,4096,4)
# Byte-backed Image.pixels expose encoded sRGB, while the float transfer targets
# store linear values. Decode once before copying print into the colour atlases.
artwork[:,:,:3] = np.where(artwork[:,:,:3] <= .04045, artwork[:,:,:3]/12.92,
    ((artwork[:,:,:3]+.055)/1.055)**2.4)


def transfer(channel, size):
    image = bpy.data.images.new("Transfer "+channel, width=size, height=size, float_buffer=True)
    image.colorspace_settings.name = "sRGB" if channel in {"colour", "emission"} else "Non-Color"
    for mat in originals:
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        output = nodes.get("Material Output")
        links.new(surfaces[mat], output.inputs["Surface"])
        target = nodes.get("Bake target") or nodes.new("ShaderNodeTexImage")
        target.name, target.image = "Bake target", image
        nodes.active = target
        bsdf = nodes.get("Principled BSDF")
        if channel == "normal": continue
        emission = nodes.get("Transfer emission") or nodes.new("ShaderNodeEmission")
        emission.name = "Transfer emission"
        colour = emission.inputs["Color"]
        for link in list(colour.links): links.remove(link)
        colour.default_value = (0,0,0,1)
        if channel == "colour" and bsdf:
            source = bsdf.inputs["Base Color"]
            if source.is_linked: links.new(source.links[0].from_socket, colour)
            else: colour.default_value = source.default_value
        elif channel == "emission":
            if mat == lcd: links.new(surfaces[mat], colour)
            elif bsdf and bsdf.inputs["Emission Strength"].default_value > 0:
                source = bsdf.inputs["Emission Color"]
                colour.default_value = source.default_value
        elif channel == "orm":
            combine = nodes.get("Transfer ORM") or nodes.new("ShaderNodeCombineXYZ")
            combine.name = "Transfer ORM"
            # Local creases retain contact, without broad dirty patches on walls.
            ao = nodes.get("Local occlusion") or nodes.new("ShaderNodeAmbientOcclusion")
            ao.name, ao.samples = "Local occlusion", 16
            ao.inputs["Distance"].default_value = .16
            soften = nodes.get("Restrained occlusion") or nodes.new("ShaderNodeMath")
            soften.name, soften.operation = "Restrained occlusion", "MULTIPLY_ADD"
            soften.inputs[1].default_value, soften.inputs[2].default_value = .45, .55
            links.new(ao.outputs["AO"], soften.inputs[0])
            links.new(soften.outputs[0], combine.inputs[0])
            for index, name, fallback in [(1,"Roughness",.75),(2,"Metallic",0)]:
                value = combine.inputs[index]
                for link in list(value.links): links.remove(link)
                value.default_value = fallback
                if bsdf:
                    source = bsdf.inputs[name]
                    if source.is_linked: links.new(source.links[0].from_socket, value)
                    else: value.default_value = source.default_value
            links.new(combine.outputs[0], colour)
        links.new(emission.outputs[0], output.inputs["Surface"])
    bpy.ops.object.select_all(action="DESELECT")
    bake_proxy.select_set(True)
    bpy.context.view_layer.objects.active = bake_proxy
    print("Transferring "+channel, flush=True)
    bpy.ops.object.bake(type="NORMAL" if channel == "normal" else "EMIT")
    pixels = np.array(image.pixels[:], dtype=np.float32).reshape(size,size,4)
    bpy.data.images.remove(image)
    return pixels


def atlas_image(label, pixels, colour=False):
    image = bpy.data.images.new(label, width=len(pixels), height=len(pixels), float_buffer=True)
    image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    image.pixels.foreach_set(pixels.ravel())
    image.filepath_raw = str(OUT/(label+".png"))
    image.file_format = "PNG"
    image.save()
    return image


maps = {}
for channel in ["normal", "orm", "colour", "emission"]:
    colour = channel in {"colour", "emission"}
    size = 3072 if colour else 1536
    raw = transfer(channel, size)
    canvas_size, offset = (4096,1024) if colour else (2048,512)
    pixels = np.zeros((canvas_size,canvas_size,4), dtype=np.float32)
    pixels[:,:,3] = 1
    if channel == "normal": pixels[:,:,:3] = (.5,.5,1)
    elif channel == "orm": pixels[:,:,:3] = (1,.85,0)
    elif channel == "colour": pixels[:] = artwork
    pixels[offset:,:size] = raw
    for surface,(x,y,w,h) in details["surfaces"].items():
        display = surface in {"campus", "iris", "topp"}
        factor = 1 if colour else 2
        left, bottom, width, height = x//factor, (4096-y-h)//factor, w//factor, h//factor
        tile = pixels[bottom:bottom+height,left:left+width,:3]
        if channel == "colour" and display: tile[:] = 0
        elif channel == "emission" and display: tile[:] = artwork[4096-y-h:4096-y,x:x+w,:3]
        elif channel == "orm":
            roughness = .26 if display else .42 if surface == "whiteboard" else .72 if surface.startswith("key-") else .9
            tile[:] = (1,roughness,0)
    maps[channel] = atlas_image("study-"+channel, pixels, colour)
    if channel == "colour":
        maps[channel].filepath_raw = str(SOURCE/"study-atlas.png")
        maps[channel].save()
    del raw, pixels

# Authored props share an atlas; source furniture retains native PBR materials.
# LCD faces use self-lit pixels so reflections cannot wash out code and diagrams.
for obj in meshes:
    bake_uv = obj.data.uv_layers["BakeUV"]
    detail_uv = obj.data.uv_layers.get("DetailUV")
    attr = obj.data.attributes.get("detail_surface")
    for face in obj.data.polygons:
        is_detail = attr and attr.data[face.index].value > 0
        for i in face.loop_indices:
            bake_uv.data[i].uv = detail_uv.data[i].uv if is_detail else bake_uv.data[i].uv*.75+Vector((0,.25))
    for name in [uv.name for uv in obj.data.uv_layers]:
        if name not in {"BakeUV", "SourceUV"}: obj.data.uv_layers.remove(obj.data.uv_layers[name])
    # BakeUV stays texcoord 0; source furniture and tiled floor keep texcoord 1.
    if obj.data.uv_layers.find("BakeUV") != 0:
        source_uv = obj.data.uv_layers.get("SourceUV")
        if source_uv:
            source_values = [corner.uv.copy() for corner in source_uv.data]
            baked_values = [corner.uv.copy() for corner in obj.data.uv_layers["BakeUV"].data]
            for i, corner in enumerate(source_uv.data): corner.uv = baked_values[i]
            for i, corner in enumerate(obj.data.uv_layers["BakeUV"].data): corner.uv = source_values[i]
            source_uv.name = "Atlas first"
            obj.data.uv_layers["BakeUV"].name = "SourceUV"
            source_uv.name = "BakeUV"
    obj.data.uv_layers.active = obj.data.uv_layers["BakeUV"]
    obj.data.uv_layers["BakeUV"].active_render = True

bpy.data.objects.remove(bake_proxy, do_unlink=True)
for obj in meshes: obj.hide_render = False
for mat in originals:
    mat.node_tree.links.new(surfaces[mat], mat.node_tree.nodes.get("Material Output").inputs["Surface"])
pbr = material("Interior PBR surfaces", (1,1,1), 1)
nodes, links = pbr.node_tree.nodes, pbr.node_tree.links
bsdf = nodes.get("Principled BSDF")
textures = {}
for channel, image in maps.items():
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    textures[channel] = texture
links.new(textures["colour"].outputs["Color"], bsdf.inputs["Base Color"])
links.new(textures["emission"].outputs["Color"], bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = 1
split = nodes.new("ShaderNodeSeparateColor")
links.new(textures["orm"].outputs["Color"], split.inputs["Color"])
links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
links.new(split.outputs["Blue"], bsdf.inputs["Metallic"])
normal = nodes.new("ShaderNodeNormalMap")
links.new(textures["normal"].outputs["Color"], normal.inputs["Color"])
links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
occlusion = nodes.new("ShaderNodeGroup")
occlusion.node_tree = group
links.new(split.outputs["Red"], occlusion.inputs["Occlusion"])
display = bpy.data.materials.new("Self-lit display pixels")
display.use_nodes = True
display.node_tree.nodes.clear()
display_texture = display.node_tree.nodes.new("ShaderNodeTexImage")
display_texture.image = maps["emission"]
display_output = display.node_tree.nodes.new("ShaderNodeOutputMaterial")
display.node_tree.links.new(display_texture.outputs["Color"], display_output.inputs["Surface"])
for obj in meshes:
    face_materials = [obj.data.materials[face.material_index] for face in obj.data.polygons]
    used = [pbr]
    if lcd in face_materials: used.append(display)
    used.extend(mat for mat in obj.data.materials if mat in native_materials and mat not in used)
    obj.data.materials.clear()
    for mat in used: obj.data.materials.append(mat)
    for face, mat in zip(obj.data.polygons, face_materials):
        face.material_index = used.index(display if mat == lcd else mat if mat in native_materials else pbr)
bpy.ops.object.select_all(action="DESELECT")
for obj in scene.objects:
    if obj.type in {"MESH","EMPTY"}: obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/"study.glb"), export_format="GLB", use_selection=True,
    export_yup=True, export_materials="EXPORT", export_extras=False, export_normals=True,
    export_texcoords=True)
print("PBR surface export complete; encode the GLB, then capture posters in WebGL.", flush=True)
