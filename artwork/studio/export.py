"""Bake the studio with Cycles. Run in background on Yunzai.blend, passing the GLB path after --."""
from pathlib import Path
import math
import sys
import tempfile

import bmesh
import bpy
import numpy as np


scene = bpy.context.scene
ops = bpy.ops.object
if not bpy.app.background or '--' not in sys.argv:
    raise RuntimeError('Use blender -b Yunzai.blend -P export.py -- output.glb')
dest = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
if dest.suffix.lower() != '.glb':
    raise ValueError('Expected a .glb output path')

prefs = bpy.context.preferences.addons['cycles'].preferences
scene.cycles.device = 'CPU'
for backend in ('OPTIX', 'CUDA', 'METAL', 'HIP'):
    try:
        prefs.compute_device_type = backend
        prefs.get_devices()
    except (TypeError, RuntimeError):
        continue
    if any(dev.type == backend for dev in prefs.devices):
        for dev in prefs.devices:
            dev.use = dev.type == backend
        scene.cycles.device = 'GPU'
        break

scene.render.engine = 'CYCLES'
scene.cycles.samples = 28
scene.cycles.max_bounces = 4
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.04
scene.render.bake.margin = 6
scene.render.bake.margin_type = 'EXTEND'
scene.render.bake.use_pass_glossy = False
scene.render.bake.use_pass_transmission = False
scene.render.bake.view_from = 'ABOVE_SURFACE'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.resolution_percentage = 100
scene.view_settings.exposure = 0.18
# The portal computes direct sunlight through the blinds in light space.
# Only bake the diffuse sky, indirect lighting and interior lamps.
scene.objects['GoldenSun'].hide_render = True


def select(items):
    ops.select_all(action='DESELECT')
    for obj in items:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = items[0]


def unlit(obj, image, name):
    material = bpy.data.materials.new(name)
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    emit = nodes.new('ShaderNodeEmission')
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = image
    links.new(tex.outputs[0], emit.inputs[0])
    links.new(emit.outputs[0], out.inputs[0])
    obj.data.materials.clear()
    obj.data.materials.append(material)


def group_meshes():
    # Preserve local procedural coordinates and interaction IDs across joins.
    # Blender uses fine hair curves. The portal generates its own coat on the
    # baked surfaces, so the curves must not cast a second layer of shadows.
    for obj in scene.objects:
        if obj.get('studio') == 'preview_coat':
            obj.hide_render = True
    items = [o for o in scene.objects if o.type in ('MESH', 'CURVE') and not o.hide_render]
    select(items)
    ops.convert(target='MESH')
    groups = {}
    for obj in list(scene.objects):
        if obj.type != 'MESH' or obj.hide_render:
            continue
        key = obj['studio']
        if key.endswith('_screen') or key == 'zone_window_backdrop':
            obj.name = key
            tex = next(n.image for n in obj.active_material.node_tree.nodes if n.type == 'TEX_IMAGE')
            unlit(obj, tex, 'Mat_' + key)
            continue
        mesh = obj.data
        if not mesh.uv_layers:
            mesh.uv_layers.new(name='UVMap')
        mesh.uv_layers[0].name = 'UVMap'
        xyz = np.empty(len(mesh.vertices) * 3, dtype='f')
        mesh.vertices.foreach_get('co', xyz)
        mesh.attributes.new('local_position', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', xyz)
        for m in mesh.materials:
            nt = m.node_tree
            for link in list(nt.links):
                if link.from_node.type == 'TEX_COORD' and link.from_socket.name == 'Object':
                    attr = nt.nodes.new('ShaderNodeAttribute')
                    attr.attribute_name = 'local_position'
                    nt.links.new(attr.outputs['Vector'], link.to_socket)
        if key == 'Static_Shell':
            bucket = 'Room'
        elif key == 'zone_cat':
            bucket = 'Cat'
        elif key.startswith('zone_dog'):
            bucket = 'Dog'
        elif key.startswith('Glow') or key == 'zone_phone':
            bucket = 'Lights'
        elif key in ('Static_Decor', 'Shag_Rug'):
            bucket = 'Furniture'
        else:
            bucket = 'Accessories'
        groups.setdefault(bucket, []).append(obj)
    return groups


def combine(items):
    labels = sorted(set(o['studio'] for o in items))
    for obj in items:
        faces = obj.data.attributes.new('studio_id', 'INT', 'FACE')
        ids = np.full(len(obj.data.polygons), labels.index(obj['studio']), dtype=np.int32)
        faces.data.foreach_set('value', ids)
        obj.name = 'part'
    select(items)
    if len(items) > 1:
        ops.join()
    ops.transform_apply(location=True, rotation=True, scale=True)
    obj = bpy.context.active_object
    mesh = obj.data
    mesh.uv_layers[0].active_render = True
    mesh.uv_layers.active = mesh.uv_layers.new(name='Lightmap')
    ops.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0025,
                             rotate_method='AXIS_ALIGNED', scale_to_bounds=False)
    ops.mode_set(mode='OBJECT')
    return obj, labels


def bake(obj, name, size, directory):
    print('Baking', name, size, flush=True)
    target = bpy.data.images.new(name, width=size, height=size, alpha=False, float_buffer=True)
    temp = []
    for m in set(obj.data.materials):
        tree = m.node_tree
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = target
        tree.nodes.active = tex
        temp.append((tree, tex))
    select([obj])
    result = ops.bake(type='COMBINED', uv_layer='Lightmap', use_clear=True)
    if 'FINISHED' not in result:
        raise RuntimeError('Cycles bake failed: ' + name)
    file = str(directory / (name + '.png'))
    target.save_render(file, scene=scene)
    for tree, node in temp:
        tree.nodes.remove(node)
    bpy.data.images.remove(target)
    return bpy.data.images.load(file)


def separate(obj, labels, texture, name):
    mesh = obj.data
    mesh.uv_layers.remove(mesh.uv_layers['UVMap'])
    mesh.uv_layers.active.name = 'UVMap'
    mesh.uv_layers.active.active_render = True
    mesh.attributes.remove(mesh.attributes['local_position'])
    unlit(obj, texture, 'Mat_' + name)
    for index, label in enumerate(labels):
        if len(labels) == 1:
            obj.name = label
            mesh.attributes.remove(mesh.attributes['studio_id'])
            if label == 'zone_cat':
                scene.cursor.location = (1.16, -0.46, 0.048)
                select([obj])
                ops.origin_set(type='ORIGIN_CURSOR')
            return
        bm = bmesh.new()
        bm.from_mesh(mesh)
        ids = bm.faces.layers.int['studio_id']
        remove = [face for face in bm.faces if face[ids] != index]
        bmesh.ops.delete(bm, geom=remove, context='FACES')
        bm.faces.layers.int.remove(ids)
        result = bpy.data.meshes.new(label)
        bm.to_mesh(result)
        bm.free()
        result.materials.append(obj.active_material)
        part = bpy.data.objects.new(label, result)
        scene.collection.objects.link(part)
        if name == 'Dog':
            pivot = {'zone_dog': 'dog_origin', 'zone_dog_head': 'dog_head',
                     'zone_dog_face': 'dog_head', 'zone_dog_tail': 'dog_tail'}[label]
            scene.cursor.location = scene[pivot]
            select([part])
            ops.origin_set(type='ORIGIN_CURSOR')
    bpy.data.objects.remove(obj, do_unlink=True)


sizes = {'Room': 3072, 'Furniture': 3072, 'Accessories': 2048, 'Cat': 1024, 'Dog': 1024, 'Lights': 768}
with tempfile.TemporaryDirectory() as folder:
    groups = group_meshes()
    # Keep the original materials in the scene until every lightmap has been baked.
    baked = []
    for name in sizes:
        print('Unwrapping', name, flush=True)
        obj, labels = combine(groups[name])
        texture = bake(obj, name, sizes[name], Path(folder))
        baked.append((obj, labels, texture, name))
    for entry in baked:
        separate(*entry)
    result = bpy.ops.export_scene.gltf(filepath=str(dest), export_format='GLB',
                              export_image_format='JPEG', export_jpeg_quality=93,
                              export_cameras=False, export_lights=False, export_animations=False)
    if 'FINISHED' not in result:
        raise RuntimeError('glTF export failed')
