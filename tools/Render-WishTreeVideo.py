"""Render frame sequences for the fixed-camera metal tree using Blender Cycles."""

from bisect import bisect_right
import argparse
import json
import math
import shutil
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector


IDLE_SECONDS = 2
SOURCE_IDLE_SECONDS = 3
DANCE_SECONDS = 5
DANCE_BRIDGE = .625
TIER_POSE_STEPS = 4
STRAY_DASHES = ('Orbit dash 158', 'Orbit dash 159')


def is_dark_orbit_dash(obj):
    return obj.name.startswith('Orbit dash ') and any(
        slot.material and slot.material.name == 'Helix · silver dashes'
        for slot in obj.material_slots
    )


def smooth(value):
    value = max(0.0, min(1.0, value))
    return value ** 3 * (10 + value * (-15 + 6 * value))


def set_frame(scene, frame):
    whole = math.floor(frame)
    scene.frame_set(whole, subframe=frame - whole)


def remove_stray_dashes(scene):
    for obj in list(scene.objects):
        if obj.name in STRAY_DASHES:
            bpy.data.objects.remove(obj, do_unlink=True)
        elif is_dark_orbit_dash(obj):
            obj.hide_render = True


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


def prepare_garland(scene, helix):
    tiers = [[] for _ in range(5)]
    for obj in scene.objects:
        if obj.get('radial factor', 1) > 1 and obj.parent and obj.parent.name.startswith('shelf_'):
            base = obj.location.copy()
            radial = Vector((base.x, base.y, 0)).normalized()
            tiers[int(obj.parent.name[-1]) - 1].append((obj, base, radial))
    if not all(tiers):
        raise RuntimeError('The source scene must contain five outer cube rims.')

    mask = bpy.data.node_groups['Gold edge mask | rounded curvature + noise']
    output = next(node for node in mask.nodes if node.type == 'GROUP_OUTPUT')
    alpha = mask.nodes.new('ShaderNodeObjectInfo').outputs['Alpha']
    amplitude = math_node(mask, 'SUBTRACT', 'Lift from the radial wave', 1, alpha)
    gain = math_node(mask, 'MULTIPLY_ADD', 'Stronger edge glow at the crest', amplitude, .95)
    gain.node.inputs[2].default_value = 1
    for name in ('Warm core', 'Gold coverage'):
        target = output.inputs[name]
        original = target.links[0].from_socket
        mask.links.new(math_node(mask, 'MULTIPLY', 'Glints follow the cubes', original, gain), target)

    by_name = {}
    for obj in scene.objects:
        if obj.name.startswith('Ball '):
            by_name.setdefault(obj.name.split(' · ', 1)[0], []).append(obj)
    balls = []
    clearance = []
    for group in by_name.values():
        ball = next((obj for obj in group if 'source_radius' in obj), None)
        if ball is None:
            continue
        location = ball.matrix_world.translation
        radius = ball.dimensions.length / (2 * math.sqrt(3))
        clearance.append((math.hypot(location.x, location.y), location.z, radius + .10))
        balls.append([(obj, obj.location.copy()) for obj in group if obj.parent == ball.parent])

    coils = [obj for obj in scene.objects if obj.type == 'CURVE' and obj.name in
             ('Helix · gold body', 'Helix · pale core', 'Helix · fine light trail')]
    widened = helix.copy()
    widened.data = helix.data.copy()
    clearance_by_point = []
    for point in helix.data.splines[0].points:
        r = math.hypot(point.co.x, point.co.y)
        needed = max((distance + math.sqrt(radius ** 2 - (point.co.z - z) ** 2)
                      for distance, z, radius in clearance if abs(point.co.z - z) < radius), default=r)
        clearance_by_point.append(max(.08, needed - r))
    # Ease the profile of the wider spiral while staying outside protruding ornaments.
    for index in range(len(clearance_by_point) - 2, -1, -1):
        clearance_by_point[index] = max(clearance_by_point[index], clearance_by_point[index + 1] - .045)
    for index in range(1, len(clearance_by_point)):
        clearance_by_point[index] = max(clearance_by_point[index], clearance_by_point[index - 1] - .045)
    coil_points = []
    for obj in coils + [widened]:
        for point, extra in zip(obj.data.splines[0].points, clearance_by_point):
            start = point.co.copy()
            direction = Vector((start.x, start.y, 0)).normalized()
            if obj == widened:
                point.co.xyz += direction * extra
            else:
                coil_points.append((point, start, direction * extra))
    wide_path = helix_path(widened)
    bpy.data.objects.remove(widened, do_unlink=True)

    dashes = [(obj, obj.scale.copy()) for obj in scene.objects if obj.name.startswith('Orbit dash ')]

    def apply(phase, weight, sector=None, pose=0):
        for index, tier in enumerate(tiers):
            for obj, base, radial in tier:
                angle = math.atan2(radial.y, radial.x)
                crest = (.5 + .5 * math.cos(angle - phase + index * .57)) ** 4
                wave = weight * crest
                pulse = pose if index == sector else 0
                offset = wave * (.105 - index * .009) + pulse * (.21 - index * .015)
                obj.location = base + radial * offset
                obj.color[3] = max(0, 1 - wave - pulse)

        for index, group in enumerate(balls):
            offset = index * 2.39996323
            shift = weight * Vector((.022 * math.sin(phase + offset),
                                   .016 * math.cos(phase + offset),
                                   .039 * math.sin(phase + offset + .65)))
            for obj, base in group:
                obj.location = base + shift
        for obj in coils:
            obj.rotation_euler.z = phase * weight
        for point, start, widening in coil_points:
            point.co.xyz = start.xyz + widening * weight
        for index, (obj, scale) in enumerate(dashes):
            obj.scale = scale * (1 + weight * .23 * math.sin(index * .17 - phase))

    return apply, wide_path, tiers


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
    garland, wide_path, tiers = prepare_garland(scene, helix)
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

    def sample(elapsed, dancing=False, sector=None, pose=0):
        if dancing:
            progress = elapsed / DANCE_SECONDS
            strength = smooth(progress / .16) * smooth((1 - progress) / .20)
            frame = progress * (len(dance_poses) - 1)
            index = min(int(frame), len(dance_poses) - 2)
            blend = frame - index
            for obj, first, second in zip(performers, dance_poses[index], dance_poses[index + 1]):
                obj.matrix_basis = rest[obj].lerp(first.lerp(second, blend), strength)
            # Keep the original choreography in the middle and match the new idle
            # motion at both ends of the clip.
            phase_time = elapsed + (2 * SOURCE_IDLE_SECONDS - DANCE_SECONDS) * smooth(progress)
            distance = min(elapsed, DANCE_SECONDS - elapsed)
            weight = 1 - smooth(distance / DANCE_BRIDGE)
            edge_time = elapsed if elapsed < DANCE_SECONDS / 2 else elapsed - DANCE_SECONDS
            turn = math.tau * edge_time / IDLE_SECONDS
            phase = math.tau * phase_time / SOURCE_IDLE_SECONDS
            phase += math.tau * edge_time * (1 / IDLE_SECONDS - 1 / SOURCE_IDLE_SECONDS) * weight
        else:
            for obj in performers:
                obj.matrix_basis = rest[obj]
            weight = 1
            turn = phase = math.tau * elapsed / IDLE_SECONDS
        phase %= math.tau
        scene['video_orbit_phase'] = phase
        scene.update_tag()
        garland(turn, weight, sector, pose)
        rotation = Matrix.Rotation(turn * weight, 3, 'Z')

        for index, obj in enumerate(air):
            offset = index * 2.39996323
            radius = .034 + (index % 5) * .007
            obj.location = rest[obj].translation + radius * Vector((math.cos(phase + offset) - math.cos(offset),
                           math.sin(phase + offset) - math.sin(offset), 0))
            obj.scale = rest[obj].to_scale() * (1 + weight * .22 * (math.sin(phase + offset) - math.sin(offset)))

        for obj in rings:
            obj.rotation_euler.z = -phase / len(obj.data.splines)

        for index, obj in enumerate(sparks):
            fraction = (index / len(sparks) + phase / (cohort * math.tau)) % 1
            obj.location = path(fraction).lerp(wide_path(fraction), weight)
            if weight:
                obj.location = rotation @ obj.location
            fade = smooth(fraction / .035) * smooth((1 - fraction) / .045)
            obj.scale = (max(fade, .0001),) * 3

    return sample, tiers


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


def add_snow_bounce(scene, graph, plate):
    position = graph.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    vector_length = graph.nodes.new('ShaderNodeVectorMath')
    vector_length.operation = 'LENGTH'
    vector_length.label = 'Distance from the tree trunk'
    graph.links.new(position, vector_length.inputs[0])
    radius = vector_length.outputs['Value']

    def smooth_range(socket, low, high, start, end, label):
        ramp = graph.nodes.new('ShaderNodeMapRange')
        ramp.label = label
        ramp.interpolation_type = 'SMOOTHERSTEP'
        ramp.inputs['From Min'].default_value = low
        ramp.inputs['From Max'].default_value = high
        ramp.inputs['To Min'].default_value = start
        ramp.inputs['To Max'].default_value = end
        graph.links.new(socket, ramp.inputs['Value'])
        return ramp.outputs['Result']

    bounce = smooth_range(radius, 1.1, 5.6, .54, 0, 'Broad warm light under the tree')
    offsets = []
    for ring_radius in (1.52, 2.14, 2.49):
        distance = math_node(graph, 'SUBTRACT', 'Distance from a gold ring', radius, ring_radius)
        offsets.append(math_node(graph, 'ABSOLUTE', 'Radius of ring spill', distance, 0))
    nearest = math_node(graph, 'MINIMUM', 'Adjacent light rings', offsets[0], offsets[1])
    nearest = math_node(graph, 'MINIMUM', 'Nearest light ring', nearest, offsets[2])
    reflected = smooth_range(nearest, .06, .58, .43, 0, 'Soft gold reflected across the snow')
    intensity = math_node(graph, 'ADD', 'Light from the tree and rings', bounce, reflected)

    grain = graph.nodes.new('ShaderNodeRGBToBW')
    grain.label = 'Photo relief and snow grains'
    graph.links.new(plate.outputs['Color'], grain.inputs[0])
    crest_mask = smooth_range(grain.outputs[0], .285, .65, 0, 1.35, 'Bright crests reflect gold, valleys keep their shadows')
    relief = graph.nodes.new('ShaderNodeBump')
    relief.label = 'Surface directions from the photographed snow relief'
    relief.inputs['Strength'].default_value = .58
    relief.inputs['Distance'].default_value = .095
    graph.links.new(grain.outputs[0], relief.inputs['Height'])

    light_vector = graph.nodes.new('ShaderNodeVectorMath')
    light_vector.operation = 'SUBTRACT'
    light_vector.inputs[0].default_value = (0, 0, .85)
    graph.links.new(position, light_vector.inputs[1])
    direction = graph.nodes.new('ShaderNodeVectorMath')
    direction.operation = 'NORMALIZE'
    graph.links.new(light_vector.outputs[0], direction.inputs[0])
    facing = graph.nodes.new('ShaderNodeVectorMath')
    facing.operation = 'DOT_PRODUCT'
    graph.links.new(direction.outputs[0], facing.inputs[0])
    graph.links.new(relief.outputs['Normal'], facing.inputs[1])
    illuminated = smooth_range(facing.outputs['Value'], .08, .68, .45, 1.2, 'Slopes facing the tree catch more light')
    intensity = math_node(graph, 'MULTIPLY', 'Light on the snowy crests', intensity, crest_mask)
    intensity = math_node(graph, 'MULTIPLY', 'Light follows the surface', intensity, illuminated)

    axis = graph.nodes.new('ShaderNodeSeparateXYZ')
    graph.links.new(position, axis.inputs[0])
    angle = math_node(graph, 'ARCTAN2', 'Bearing around the tree', axis.outputs['Y'], axis.outputs['X'])
    turn = graph.nodes.new('ShaderNodeValue')
    drive_phase(turn.outputs[0], scene, 'theta')
    travel = math_node(graph, 'SUBTRACT', 'Moving light on the snow', angle, turn.outputs[0])
    crest = math_node(graph, 'COSINE', 'Warm reflection passes around the rings', travel, 0)
    variation = math_node(graph, 'MULTIPLY', 'Reflected light variation', crest, .16)
    variation = math_node(graph, 'ADD', 'Reflected light baseline', variation, 1)

    tint = graph.nodes.new('ShaderNodeMixRGB')
    tint.label = 'Warm reflection in the PDF snow'
    tint.blend_type = 'ADD'
    tint.inputs[2].default_value = (1, .61, .24, 1)
    graph.links.new(math_node(graph, 'MULTIPLY', 'Per-grain reflection', intensity, variation), tint.inputs[0])
    graph.links.new(plate.outputs['Color'], tint.inputs[1])
    return tint.outputs[0]


def apply_snow_texture(scene, path):
    material = bpy.data.materials['Snow · source color and physical surface']
    graph = material.node_tree
    source = next(node for node in graph.nodes if node.type == 'TEX_IMAGE')
    camera_ray = next(node for node in graph.nodes if node.type == 'LIGHT_PATH').outputs['Is Camera Ray']
    plate = graph.nodes.new('ShaderNodeTexImage')
    plate.label = 'PDF snow photographed surface'
    plate.image = bpy.data.images.load(str(path.resolve()))
    plate.image.pack()
    plate.extension = source.extension
    graph.links.new(source.inputs['Vector'].links[0].from_socket, plate.inputs['Vector'])
    # Compensate for AgX darkening the original sRGB artwork on the camera pass.
    emission = next(node for node in graph.nodes if node.type == 'EMISSION')
    emission.inputs['Strength'].default_value = 1.40
    bounce = add_snow_bounce(scene, graph, plate)

    # Preserve the original material for rays reflected in the ornaments.
    for channel in ('Color', 'Alpha'):
        start = source.outputs[channel]
        destinations = [link.to_socket for link in start.links]
        choose = graph.nodes.new('ShaderNodeMixRGB')
        choose.label = f'PDF {channel.lower()} for camera rays'
        graph.links.new(camera_ray, choose.inputs[0])
        graph.links.new(start, choose.inputs[1])
        graph.links.new(bounce if channel == 'Color' else plate.outputs['Alpha'], choose.inputs[2])
        for destination in destinations:
            graph.links.new(choose.outputs[0], destination)

    rings = bpy.data.materials['Snow rings · yellow gold'].node_tree
    ring_emission = next(node for node in rings.nodes if node.type == 'EMISSION')
    ring_strength = ring_emission.inputs['Strength'].default_value
    camera = rings.nodes.new('ShaderNodeLightPath').outputs['Is Camera Ray']
    boost = math_node(rings, 'MULTIPLY', 'Extra glow from the visible ground rings', camera, ring_strength * .55)
    glow = math_node(rings, 'ADD', 'Ground ring light', boost, ring_strength)
    rings.links.new(glow, ring_emission.inputs['Strength'])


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


def camera_effect_bounds(scene, obj):
    projected = [world_to_camera_view(scene, scene.camera, obj.matrix_world @ Vector(vertex))
                 for vertex in obj.bound_box]
    left = min(point.x for point in projected)
    right = max(point.x for point in projected)
    top = 1 - max(point.y for point in projected)
    bottom = 1 - min(point.y for point in projected)
    return (left + right) / 2, (top + bottom) / 2, (right - left) / 2


def render_tier_poses(directory, scene, sample, tiers, badges, region_top=None):
    target = directory / 'poses'
    target.mkdir(exist_ok=True)
    width = scene.render.resolution_x * scene.render.resolution_percentage // 100
    height = scene.render.resolution_y * scene.render.resolution_percentage // 100
    anchors = []
    for sector, tier in enumerate(tiers):
        sample(0, sector=sector, pose=1)
        bpy.context.view_layer.update()
        projected = [world_to_camera_view(scene, scene.camera, obj.matrix_world @ Vector(vertex))
                     for obj, _, _ in tier for vertex in obj.bound_box]
        x0 = max(0, math.floor(min(point.x for point in projected) * width) - 65)
        x1 = min(width, math.ceil(max(point.x for point in projected) * width) + 65)
        y0 = max(0, math.floor((1 - max(point.y for point in projected)) * height) - 60)
        y1 = min(height, math.ceil((1 - min(point.y for point in projected)) * height) + 60)
        anchors.append([x0, y0, x1, y1])
        if region_top is not None and y1 <= region_top:
            continue
        for step in range(1, TIER_POSE_STEPS + 1):
            sample(0, sector=sector, pose=step / TIER_POSE_STEPS)
            render_frame(scene, target / f'{sector + 1}-{step}.png', badges)
            print(f'TIER_POSE {sector + 1} {step}/{TIER_POSE_STEPS}', flush=True)
    sample(0, sector=-1)
    bpy.context.view_layer.update()
    star = camera_effect_bounds(scene, scene.objects['Star lattice · four corners'])[:2]
    glints = [camera_effect_bounds(scene, obj) for obj in scene.objects if obj.name.startswith('Gold flare ')]
    (target / 'layout.json').write_text(json.dumps({
        'width': width, 'height': height, 'star': star,
        'steps': TIER_POSE_STEPS, 'tiers': anchors, 'glints': glints,
    }))


def render_clips(directory, fps, percentage, samples, previous_dance=None, snow_texture=None, region_top=None):
    scene = bpy.context.scene
    remove_stray_dashes(scene)
    configure(scene, percentage, samples)
    if snow_texture is not None:
        apply_snow_texture(scene, snow_texture)
    if region_top is not None:
        height = scene.render.resolution_y * percentage // 100
        if not 0 < region_top < height:
            raise ValueError('The region top must be inside the output frame.')
        scene.render.use_border = True
        scene.render.use_crop_to_border = True
        scene.render.border_min_x = scene.render.border_min_y = 0
        scene.render.border_max_x = 1
        scene.render.border_max_y = (height - region_top + .25) / height
    sample, tiers = prepare_motion(scene)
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
                shutil.copyfile(directory / 'calm' / path.name, path)
            elif (name == 'dance' and previous_dance is not None
                  and DANCE_BRIDGE <= index / fps <= DANCE_SECONDS - DANCE_BRIDGE):
                shutil.copyfile(previous_dance / path.name, path)
            else:
                sample(index / fps, dancing=name == 'dance')
                render_frame(scene, path, badges)
            print(f'VIDEO_FRAME {name} {index + 1}/{count}', flush=True)
    render_tier_poses(directory, scene, sample, tiers, badges, region_top)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('fps', type=int)
    parser.add_argument('percentage', type=int)
    parser.add_argument('samples', type=int)
    parser.add_argument('--previous-dance', type=Path)
    parser.add_argument('--snow-texture', type=Path)
    parser.add_argument('--region-top', type=int, help='Render only the rows at and below this top offset.')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    if args.previous_dance and args.region_top:
        parser.error('A cropped render cannot reuse full-frame dance frames.')
    render_clips(args.directory, args.fps, args.percentage, args.samples, args.previous_dance,
                 args.snow_texture, args.region_top)
