"""Render frame sequences for the fixed-camera metal tree using Blender Cycles."""

import math
import shutil
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


def smooth(value):
    value = max(0.0, min(1.0, value))
    return value * value * (3 - 2 * value)


def set_frame(scene, frame):
    whole = math.floor(frame)
    scene.frame_set(whole, subframe=frame - whole)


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
    configure(scene, percentage, samples)
    neutral = scene.timeline_markers['Neutral source pose'].frame
    dance_start = scene.timeline_markers['Dance'].frame
    dance_end = scene.timeline_markers['Return to idle'].frame
    set_frame(scene, neutral)
    camera = scene.camera
    camera_matrix = camera.matrix_world.copy()
    camera.animation_data_clear()
    camera.matrix_world = camera_matrix
    badges = [obj for obj in scene.objects if 'badge_ref_size' in obj]

    rest = {
        obj: obj.matrix_basis.copy()
        for obj in scene.objects
        if obj.animation_data and obj.animation_data.action
    }
    scene['video_motion_weight'] = 1.0
    for material in bpy.data.materials:
        graph = material.node_tree
        if graph is None or graph.animation_data is None:
            continue
        for channel in graph.animation_data.drivers:
            driver = channel.driver
            if 'fps_base / fps' not in driver.expression:
                continue
            weight = driver.variables.new()
            weight.name = 'video_weight'
            weight.type = 'SINGLE_PROP'
            weight.targets[0].id_type = 'SCENE'
            weight.targets[0].id = scene
            weight.targets[0].data_path = '["video_motion_weight"]'
            driver.expression = f'({driver.expression}) * video_weight'

    directory.mkdir(parents=True, exist_ok=True)
    anchor = directory / 'anchor.png'
    render_frame(scene, anchor, badges)
    for name, duration in (('calm', 3), ('dance', 5)):
        target = directory / name
        target.mkdir(exist_ok=True)
        count = duration * fps
        for index in range(count):
            path = target / f'{index:04d}.png'
            if path.exists():
                continue
            phase = index / (count - 1)
            if index in (0, count - 1):
                shutil.copyfile(anchor, path)
            elif name == 'calm':
                mirrored = count - 1 - index
                if index > mirrored:
                    # The return trip samples exactly the same poses and lighting.
                    shutil.copyfile(target / f'{mirrored:04d}.png', path)
                else:
                    travel = (1 - math.cos(math.tau * phase)) / 2
                    set_frame(scene, neutral + (dance_start - neutral) * .67 * travel)
                    render_frame(scene, path, badges)
            else:
                strength = smooth(phase / .12) * smooth((1 - phase) / .16)
                scene['video_motion_weight'] = strength
                scene.update_tag()
                set_frame(scene, dance_start + (dance_end - dance_start) * phase)
                if strength < 1:
                    for obj, neutral_pose in rest.items():
                        obj.matrix_basis = neutral_pose.lerp(obj.matrix_basis, strength)
                    bpy.context.view_layer.update()
                render_frame(scene, path, badges)
            print(f'VIDEO_FRAME {name} {index + 1}/{count}', flush=True)


output, fps_arg, percentage_arg, samples_arg = sys.argv[sys.argv.index('--') + 1:]
render_clips(Path(output), int(fps_arg), int(percentage_arg), int(samples_arg))
