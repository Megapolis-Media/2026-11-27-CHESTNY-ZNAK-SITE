"""Render frame sequences for the fixed-camera metal tree using Blender Cycles."""

from bisect import bisect_right
import math
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


IDLE_SECONDS = 3
DANCE_SECONDS = 5
STRAY_DASHES = ('Orbit dash 158', 'Orbit dash 159')


def smooth(value):
    value = max(0.0, min(1.0, value))
    return value ** 3 * (10 + value * (-15 + 6 * value))


def set_frame(scene, frame):
    whole = math.floor(frame)
    scene.frame_set(whole, subframe=frame - whole)


def remove_stray_dashes(scene):
    for name in STRAY_DASHES:
        obj = scene.objects.get(name)
        if obj is not None:
            bpy.data.objects.remove(obj, do_unlink=True)


def drive_phase(socket, scene, expression):
    driver = socket.driver_add('default_value').driver
    while driver.variables:
        driver.variables.remove(driver.variables[0])
    phase = driver.variables.new()
    phase.name = 'theta'
    phase.type = 'SINGLE_PROP'
    phase.targets[0].id_type = 'SCENE'
    phase.targets[0].id = scene
    phase.targets[0].data_path = '["video_orbit_phase"]'
    driver.type = 'SCRIPTED'
    driver.expression = expression


def math_node(graph, operation, label, left, right):
    node = graph.nodes.new('ShaderNodeMath')
    node.label = label
    node.operation = operation
    for socket, source in zip(node.inputs, (left, right)):
        if isinstance(source, bpy.types.NodeSocket):
            graph.links.new(source, socket)
        else:
            socket.default_value = source
    return node.outputs[0]


def configure_loop_shaders(scene, helix):
    field = bpy.data.node_groups['Shared light field | 4D world noise']
    nodes = {node.label: node for node in field.nodes}
    clock = nodes['Continuous scene time in seconds'].outputs[0]
    drive_phase(clock, scene, '0.55*sin(theta) + 0.30*(1-cos(theta))')
    offset = field.nodes.new('ShaderNodeCombineXYZ')
    offset.label = 'Closed orbit for the light field'
    offset.location = (-810, 750)
    for axis, term in enumerate(('0.31*(cos(theta)-1)', '0.28*sin(theta)', '0.54*sin(theta)')):
        drive_phase(offset.inputs[axis], scene, term)
    field.links.new(offset.outputs[0], nodes['The same field moves through the whole tree'].inputs[1])

    graph = helix.data.materials[0].node_tree
    emission = next(node for node in graph.nodes if node.type == 'EMISSION')
    strength = emission.inputs['Strength'].default_value
    phase = graph.nodes.new('ShaderNodeValue')
    phase.label = 'Upward helix pulse phase'
    drive_phase(phase.outputs[0], scene, 'theta')
    position = graph.nodes.new('ShaderNodeNewGeometry')
    coordinates = graph.nodes.new('ShaderNodeSeparateXYZ')
    graph.links.new(position.outputs['Position'], coordinates.inputs[0])
    z = math_node(graph, 'MULTIPLY', 'Pulse spacing along the tree', coordinates.outputs['Z'], 2.45)
    travel = math_node(graph, 'SUBTRACT', 'Flow toward the crown', z, phase.outputs[0])
    crest = math_node(graph, 'COSINE', 'Traveling pulse', travel, 0)
    gain = math_node(graph, 'MULTIPLY', 'Light modulation', crest, strength * .14)
    total = math_node(graph, 'ADD', 'Base glow plus moving highlight', gain, strength)
    graph.links.new(total, emission.inputs['Strength'])


def helix_path(helix):
    points = [helix.matrix_world @ point.co.to_3d() for point in helix.data.splines[0].points]
    if points[0].z > points[-1].z:
        points.reverse()
    distance = [0.0]
    for previous, point in zip(points, points[1:]):
        distance.append(distance[-1] + (point - previous).length)

    def at(fraction):
        length = fraction * distance[-1]
        index = min(bisect_right(distance, length) - 1, len(points) - 2)
        partial = (length - distance[index]) / (distance[index + 1] - distance[index])
        return points[index].lerp(points[index + 1], partial) + Vector((0, 0, -.055))

    return at


def prepare_motion(scene):
    neutral = scene.timeline_markers['Neutral source pose'].frame
    dance_start = scene.timeline_markers['Dance'].frame
    dance_end = scene.timeline_markers['Return to idle'].frame
    set_frame(scene, neutral)
    camera = scene.camera
    camera_matrix = camera.matrix_world.copy()
    camera.animation_data_clear()
    camera.matrix_world = camera_matrix
    bpy.context.view_layer.update()

    rest = {obj: obj.matrix_basis.copy() for obj in scene.objects
            if obj.animation_data and obj.animation_data.action}
    air = [obj for obj in rest if obj.name.startswith('Air mote ')]
    rings = [scene.objects[name] for name in ('Snow ring 2', 'Snow ring 4')]
    sparks = sorted((obj for obj in rest if obj.name.startswith('Orbit spark ')), key=lambda obj: obj.name)
    procedural = set(air + rings + sparks)
    performers = [obj for obj in rest if obj not in procedural]
    dance_poses = []
    # Cycles evaluates object actions again when a render starts. Sample the source actions
    # once, then detach them so the blended boundary pose is the one Cycles renders.
    for frame in range(dance_start, dance_end + 1):
        set_frame(scene, frame)
        dance_poses.append([obj.matrix_basis.copy() for obj in performers])
    set_frame(scene, neutral)
    for obj in rest:
        obj.animation_data_clear()

    helix = scene.objects['Helix · gold body']
    path = helix_path(helix)
    # Four identical sets take turns on each quarter of the spiral.
    cohort = 4
    stride = len(sparks) // cohort
    for obj in sparks[stride * cohort:]:
        obj.hide_render = True
    sparks = sparks[:stride * cohort]
    templates = [obj.data for obj in sparks[:stride]]
    for index, obj in enumerate(sparks):
        obj.data = templates[index % stride]

    scene['video_orbit_phase'] = 0.0
    configure_loop_shaders(scene, helix)

    def sample(elapsed, dancing=False):
        if dancing:
            progress = elapsed / DANCE_SECONDS
            strength = smooth(progress / .16) * smooth((1 - progress) / .20)
            frame = progress * (len(dance_poses) - 1)
            index = min(int(frame), len(dance_poses) - 2)
            blend = frame - index
            for obj, first, second in zip(performers, dance_poses[index], dance_poses[index + 1]):
                obj.matrix_basis = rest[obj].lerp(first.lerp(second, blend), strength)
            # Fit two forward passes into the dance, keeping the idle speed at both ends.
            phase_time = elapsed + (2 * IDLE_SECONDS - DANCE_SECONDS) * smooth(progress)
        else:
            for obj in performers:
                obj.matrix_basis = rest[obj]
            phase_time = elapsed
        phase = math.tau * (phase_time / IDLE_SECONDS % 1)
        scene['video_orbit_phase'] = phase
        scene.update_tag()

        for index, obj in enumerate(air):
            offset = index * 2.39996323
            radius = .034 + (index % 5) * .007
            obj.location = rest[obj].translation + radius * Vector((math.cos(phase + offset) - math.cos(offset),
                           math.sin(phase + offset) - math.sin(offset), 0))

        for obj in rings:
            obj.rotation_euler.z = -phase / len(obj.data.splines)

        for index, obj in enumerate(sparks):
            fraction = (index / len(sparks) + phase / (cohort * math.tau)) % 1
            obj.location = path(fraction)
            fade = smooth(fraction / .035) * smooth((1 - fraction) / .045)
            obj.scale = (max(fade, .0001),) * 3

    return sample


def configure(scene, percentage, samples):
    preferences = bpy.context.preferences.addons['cycles'].preferences
    preferences.compute_device_type = 'OPTIX'
    preferences.refresh_devices()
    if not any(device.type == 'OPTIX' for device in preferences.devices):
        raise RuntimeError('No OptiX device is available for this render.')
    for device in preferences.devices:
        device.use = device.type == 'OPTIX'
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'GPU'
    scene.cycles.samples = samples
    scene.cycles.adaptive_threshold = .05
    scene.render.resolution_percentage = percentage
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.use_persistent_data = True


def render_frame(scene, path, badges):
    if not path.exists():
        camera = scene.camera
        right = camera.matrix_world.to_quaternion() @ Vector((1, 0, 0))
        bpy.context.view_layer.update()
        for badge in badges:
            center = badge.matrix_world.translation
            screen = world_to_camera_view(scene, camera, center)
            sample = world_to_camera_view(scene, camera, center + right)
            width = badge.get('badge_screen_width', 56 / 720)
            scale = width / ((sample.x - screen.x) * badge['badge_ref_size'])
            badge.scale = (scale, scale, scale)
        temporary = path.with_suffix('.partial.png')
        scene.render.filepath = str(temporary)
        bpy.ops.render.render(write_still=True)
        temporary.replace(path)


def render_clips(directory, fps, percentage, samples):
    scene = bpy.context.scene
    remove_stray_dashes(scene)
    configure(scene, percentage, samples)
    sample = prepare_motion(scene)
    badges = [obj for obj in scene.objects if 'badge_ref_size' in obj]

    directory.mkdir(parents=True, exist_ok=True)
    for name, duration in (('calm', IDLE_SECONDS), ('dance', DANCE_SECONDS)):
        target = directory / name
        target.mkdir(exist_ok=True)
        count = duration * fps
        for index in range(count):
            path = target / f'{index:04d}.png'
            if path.exists():
                continue
            if name == 'dance' and index == 0:
                temporary = path.with_suffix('.partial.png')
                temporary.write_bytes((directory / 'calm' / path.name).read_bytes())
                temporary.replace(path)
            else:
                sample(index / fps, dancing=name == 'dance')
                render_frame(scene, path, badges)
            print(f'VIDEO_FRAME {name} {index + 1}/{count}', flush=True)


if __name__ == '__main__':
    output, fps_arg, percentage_arg, samples_arg = sys.argv[sys.argv.index('--') + 1:]
    render_clips(Path(output), int(fps_arg), int(percentage_arg), int(samples_arg))
