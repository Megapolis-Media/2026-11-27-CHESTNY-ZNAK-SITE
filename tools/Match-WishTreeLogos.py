"""Give the Blender scan ornaments the same square face and palette as the web tree."""

import math
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


BADGE_HEIGHT_FRACTION = 56 / 1280
BADGE_MARK = (
    ((.22, .38), (.22, .22), (.38, .22)),
    ((.62, .22), (.78, .22), (.78, .38)),
    ((.78, .62), (.78, .78), (.62, .78)),
    ((.38, .78), (.22, .78), (.22, .62)),
    ((.33, .48), (.465, .61), (.65, .385)),
)


def camera_color(material, color, strength):
    graph = material.node_tree
    output = next(node for node in graph.nodes if node.type == 'OUTPUT_MATERIAL')
    visible_shader = output.inputs['Surface'].links[0].from_socket
    emission = None
    if visible_shader.node.type == 'MIX_SHADER':
        candidate = visible_shader.node.inputs[2].links[0].from_node
        if candidate.type == 'EMISSION':
            emission = candidate
    if emission is None:
        emission = graph.nodes.new('ShaderNodeEmission')
        emission.label = 'PDF ornament color for camera rays'
        ray = graph.nodes.new('ShaderNodeLightPath')
        switch = graph.nodes.new('ShaderNodeMixShader')
        graph.links.new(ray.outputs['Is Camera Ray'], switch.inputs[0])
        graph.links.new(visible_shader, switch.inputs[1])
        graph.links.new(emission.outputs[0], switch.inputs[2])
        graph.links.new(switch.outputs[0], output.inputs['Surface'])
    emission.inputs['Color'].default_value = (*color, 1.0)
    emission.inputs['Strength'].default_value = strength


def apply_pdf_palette(scene, version):
    if version == 'metal':
        gray = ['Badge · inset']
        yellow = ['Badge · check mark', 'Badge · gold inset', 'Badge · outer outline', 'Badge · warm outline']
        face_color, line_color = (.134, .149, .175), (.451, .474, .024)
    else:
        gray = ['Scan ornament · PDF gray #676B6C']
        yellow = ['Scan symbol · warm yellow', 'Scan rim · soft gold']
        face_color, line_color = (.111, .121, .156), (.448, .465, .009)
    exposure = 2 ** -scene.view_settings.exposure
    for name in gray:
        camera_color(bpy.data.materials[name], face_color, exposure)
    for name in yellow:
        camera_color(bpy.data.materials[name], line_color, exposure * 2)


def rounded_square(size, radius, depth):
    half = size / 2 - radius
    result = []
    for quadrant, (x, y) in enumerate(((half, half), (-half, half), (-half, -half), (half, -half))):
        for step in range(7):
            angle = (quadrant + step / 6) * math.pi / 2
            result.append((x + radius * math.cos(angle), y + radius * math.sin(angle), depth))
    return result


def make_surface(name, outline, front, parent, collection, vertical_scale, thickness=0, edge=None):
    count = len(outline)
    faces = [tuple(range(count))]
    vertices = outline
    if thickness:
        vertices += [(x, y, z - thickness) for x, y, z in outline]
        faces.append(tuple(reversed(range(count, 2 * count))))
        for index in range(count):
            neighbor = (index + 1) % count
            faces.append((neighbor, index, index + count, neighbor + count))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(front)
    if edge:
        mesh.materials.append(edge)
        for polygon in list(mesh.polygons)[1:]:
            polygon.material_index = 1
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    obj.parent = parent
    obj.scale.y = vertical_scale


def make_symbol(root, collection, size, material, vertical_scale):
    curve = bpy.data.curves.new(root.name + ' · check', 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = size * .0325
    curve.bevel_resolution = 4
    curve.use_fill_caps = True
    curve.materials.append(material)
    for segment in BADGE_MARK:
        stroke = curve.splines.new('POLY')
        stroke.points.add(len(segment) - 1)
        for point, (x, y) in zip(stroke.points, segment):
            point.co = ((x - .5) * size, (.5 - y) * size, .006, 1)
    obj = bpy.data.objects.new(curve.name, curve)
    collection.objects.link(obj)
    obj.parent = root
    obj.scale.y = vertical_scale


def standardize_badges(scene, version):
    materials = bpy.data.materials
    if version == 'metal':
        housings = [obj for obj in scene.objects if obj.name.startswith('Scan badge ') and ' · ' not in obj.name]
        gray, rim, glyph, edge = ('Badge · inset', 'Badge · gold inset', 'Badge · check mark', 'Badge · plated amber')
    else:
        housings = [obj for obj in scene.objects if obj.name.startswith('Scan ornament ') and obj.name.endswith(' · gold housing')]
        gray, rim, glyph, edge = ('Scan ornament · PDF gray #676B6C', 'Scan rim · soft gold',
                                  'Scan symbol · warm yellow', 'Scan ornament · polished gold frame')
    if not housings:
        raise RuntimeError(f'No {version} scan ornaments found')

    bpy.context.view_layer.update()
    camera = scene.camera
    camera_origin = camera.matrix_world.translation
    orientation = camera.matrix_world.to_quaternion()
    camera_right = orientation @ Vector((1, 0, 0))
    camera_up = orientation @ Vector((0, 1, 0))
    camera_back = orientation @ Vector((0, 0, 1))
    screen_width = BADGE_HEIGHT_FRACTION * scene.render.resolution_y / scene.render.resolution_x
    for housing in housings:
        name = housing.name.split(' · ')[0]
        collection = housing.users_collection[0]
        bounds = [housing.matrix_world @ Vector(vertex) for vertex in housing.bound_box]
        center = sum(bounds, Vector()) / len(bounds)
        center_depth = (camera_origin - center).dot(camera_back)
        front = max((point - center).dot(camera_back) for point in bounds)
        center = camera_origin + (center - camera_origin) * (1 - front / center_depth)
        location = world_to_camera_view(scene, camera, center)
        horizontal = world_to_camera_view(scene, camera, center + camera_right).x - location.x
        vertical = world_to_camera_view(scene, camera, center + camera_up).y - location.y
        size = screen_width / horizontal
        vertical_scale = horizontal * scene.render.resolution_x / (vertical * scene.render.resolution_y)

        root = bpy.data.objects.new(name + ' · square ornament', None)
        collection.objects.link(root)
        root.parent = housing.parent
        matrix = orientation.to_matrix().to_4x4()
        matrix.translation = center
        root.matrix_world = matrix
        align = root.constraints.new('COPY_ROTATION')
        align.target = camera
        root['badge_ref_size'] = size
        root['badge_screen_width'] = screen_width

        make_surface(root.name + ' · housing', rounded_square(size, size * .16, 0),
                     materials[rim], root, collection, vertical_scale, size * .18, materials[edge])
        make_surface(root.name + ' · graphite', rounded_square(size * .80, size * .10, .002),
                     materials[gray], root, collection, vertical_scale)
        make_symbol(root, collection, size, materials[glyph], vertical_scale)

        for obj in collection.objects:
            belongs_to_original = obj == housing or obj.name.startswith(name + ' · ')
            keep = obj == root or obj.parent == root or obj.name.endswith(' · upper loop')
            if belongs_to_original and not keep:
                obj.hide_render = True
                obj.hide_viewport = True


version, destination, preview = sys.argv[sys.argv.index('--') + 1:]
scene = bpy.context.scene
apply_pdf_palette(scene, version)
standardize_badges(scene, version)
bpy.ops.wm.save_as_mainfile(filepath=str(Path(destination).resolve()))
if preview != '-':
    preferences = bpy.context.preferences.addons['cycles'].preferences
    preferences.compute_device_type = 'OPTIX'
    preferences.refresh_devices()
    for device in preferences.devices:
        device.use = device.type == 'OPTIX'
    scene.cycles.device = 'GPU'
    scene.render.filepath = str(Path(preview).resolve())
    scene.cycles.samples = 32
    bpy.ops.render.render(write_still=True)
