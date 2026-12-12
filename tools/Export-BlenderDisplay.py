"""Export the approved Blender scenes and their motion for the native display."""
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "native-display" / "assets"
KINDS = ("metal", "pdf")
PDF_BOUNDS = (168, 219, 272, 335)


def axis(vector):
    x, y, z = vector
    return [x, z, -y]


def orientation(quaternion):
    w, x, y, z = quaternion
    return [x, z, -y, w]


def source_position(obj):
    return axis(obj.matrix_world.translation)


def rig_for(obj, kind):
    if kind == "metal":
        if obj.parent and re.fullmatch(r"(shelf_\d|accent_\d+|trunk_\d|crown)", obj.parent.name):
            return obj.parent.name
        # A few crown details are authored in camera space. They still follow the crown in the player.
        if obj.name.startswith("Star lattice ·"):
            return "crown"
        return "stage"
    if any(group.name.startswith("04 · Pixel crown") for group in obj.users_collection):
        return "crown"
    y = obj.get("reference band")
    if y is None and obj.name.startswith(("Ornament ", "Scan ornament ", "Faceted gem ")):
        from bpy_extras.object_utils import world_to_camera_view

        y = (1 - world_to_camera_view(bpy.context.scene, bpy.context.scene.camera,
                                      obj.matrix_world.translation).y) * 647
    if y is None:
        return "stage"
    return f"shelf_{1 + sum(y >= boundary for boundary in PDF_BOUNDS)}"


def keep(obj):
    if obj.hide_render or obj.type not in {"MESH", "CURVE"}:
        return False
    if any(group.hide_render for group in obj.users_collection):
        return False
    return not obj.name.startswith(("Backdrop", "Snow · horizontal", "Original PDF snow",
                                    "Crown halo", "Crown · web ", "Crown texture"))


def survey_material(material):
    graph = material.node_tree
    pbr = next((node for node in graph.nodes if node.type == "BSDF_PRINCIPLED"), None)
    emission = next((node for node in graph.nodes if node.type == "EMISSION"), None)
    if pbr:
        base = tuple(pbr.inputs["Base Color"].default_value)
        if pbr.inputs["Base Color"].is_linked:
            mix = pbr.inputs["Base Color"].links[0].from_node
            if mix.type == "MIX_RGB" and not mix.inputs[1].is_linked:
                base = tuple(mix.inputs[1].default_value)
            else:
                base = tuple(material.diffuse_color)
        amount = pbr.inputs["Emission Strength"].default_value if not pbr.inputs["Emission Strength"].is_linked else 0
        color = tuple(pbr.inputs["Emission Color"].default_value)
        if material.name.startswith("Star ·") and pbr.inputs["Emission Strength"].is_linked:
            amount = 1.05 if "edge" in material.name else .62
        if material.name.startswith("Pedestal") and pbr.inputs["Emission Strength"].is_linked:
            amount = .24
            color = (.96, .64, .02, 1)
        return (base, pbr.inputs["Metallic"].default_value, pbr.inputs["Roughness"].default_value, color, amount)
    if emission:
        color = tuple(emission.inputs["Color"].default_value)
        return (color, .12, .17, color, emission.inputs["Strength"].default_value)
    return (tuple(material.diffuse_color), .28, .3, (0, 0, 0, 1), 0)


def runtime_material(source, cache):
    if source in cache:
        return cache[source]
    color, metal, rough, emissive, amount = survey_material(source)
    name = source.name
    edge = ("| gold on" in name or " · gold edges (" in name)
    prefix = "GLOW_" if edge else "BASE_"
    material = bpy.data.materials.new(prefix + str(len(cache)))
    material.use_nodes = True
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color[:3], 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = max(.064, rough)
    bsdf.inputs["Emission Color"].default_value = emissive
    bsdf.inputs["Emission Strength"].default_value = min(3.9, amount)
    if "Pedestal" in name and "metal" not in name:
        material["pedestal"] = True
    cache[source] = material
    return material


def grouped_geometry(source_objects, kind):
    batches = {}
    depsgraph = bpy.context.evaluated_depsgraph_get()
    material_cache = {}
    for obj in source_objects:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        if mesh is None:
            continue
        group = rig_for(obj, kind)
        uv_layer = mesh.uv_layers.get("Face UV") or mesh.uv_layers.active
        for polygon in mesh.polygons:
            source = mesh.materials[polygon.material_index] if mesh.materials else None
            if source is None or not source.use_nodes:
                continue
            material = runtime_material(source, material_cache)
            key = (group, material)
            if key not in batches:
                batches[key] = ([], [], [], [], {})
            verts, faces, smooth, textures, indices = batches[key]
            face = []
            loop_uvs = []
            for li in polygon.loop_indices:
                vi = mesh.loops[li].vertex_index
                vk = (obj.name, vi)
                if vk not in indices:
                    vertex = evaluated.matrix_world @ mesh.vertices[vi].co
                    indices[vk] = len(verts)
                    verts.append(vertex)
                face.append(indices[vk])
                loop_uvs.append(tuple(uv_layer.data[li].uv) if uv_layer else (0.5, 0.5))
            faces.append(face)
            smooth.append(polygon.use_smooth)
            textures.extend(loop_uvs)
        evaluated.to_mesh_clear()
    return batches


def freeze_camera(scene):
    camera = scene.camera
    aspect = scene.render.resolution_y * scene.render.pixel_aspect_y
    aspect /= scene.render.resolution_x * scene.render.pixel_aspect_x
    fov = math.degrees(2 * math.atan(camera.data.sensor_width * aspect / (2 * camera.data.lens)))
    return {
        "position": source_position(camera),
        "orientation": orientation(camera.matrix_world.to_quaternion()),
        "fov": fov,
        "focal": camera.data.lens,
        "aspect": scene.render.resolution_x / scene.render.resolution_y,
        "shift": camera.data.shift_y,
    }


def sample_clips(scene, groups):
    names = sorted(name for name in groups if name in bpy.data.objects and name != "stage")
    clips = {}
    for key, start, end in (("idle", 2, 130), ("dance", 130, 290)):
        frames = []
        for frame in range(start, end + 1, 4):
            scene.frame_set(frame)
            row = []
            for name in names:
                obj = bpy.data.objects[name]
                row.extend(axis(obj.location))
                row.extend(orientation(obj.rotation_quaternion))
            frames.append(row)
        clips[key] = {"duration": (end - start) / scene.render.fps, "frames": frames}
    scene.frame_set(1)
    return {"rig": names, "clips": clips}


def export(kind, filename):
    bpy.ops.wm.open_mainfile(filepath=str(filename))
    scene = bpy.context.scene
    scene.frame_set(1)
    info = {"camera": freeze_camera(scene)}
    original = list(scene.objects)
    batches = grouped_geometry([obj for obj in original if keep(obj)], kind)
    groups = {key[0] for key in batches}
    if kind == "metal":
        info["motion"] = sample_clips(scene, groups)
        snow = bpy.data.images["Source snow · project RGBA"]
        info["snow_top"] = 877 / 1280
        info["ground"] = -.021
        info["height"] = 10.65
    else:
        snow = bpy.data.images["Snow extracted from ёлка.pdf"]
        info["snow_top"] = 0.0
        info["ground"] = bpy.data.objects["Original PDF snow · horizontal receiver"].location.z
        info["height"] = 4.20
    (OUTPUT / f"{kind}-snow.png").write_bytes(snow.packed_file.data)
    bpy.ops.object.select_all(action="DESELECT")
    group_nodes = {}
    for name in groups:
        group_nodes[name] = bpy.data.objects.new("Rig_" + name, None)
        scene.collection.objects.link(group_nodes[name])
        group_nodes[name].select_set(True)
    for index, ((group, material), (verts, faces, smooth, uv, _)) in enumerate(batches.items(), 1):
        mesh = bpy.data.meshes.new("Batch " + str(index))
        mesh.from_pydata(verts, [], faces)
        mesh.materials.append(material)
        mesh.update()
        for polygon, use_smooth in zip(mesh.polygons, smooth):
            polygon.use_smooth = use_smooth
        layer = mesh.uv_layers.new(name="UVMap")
        for loop, value in zip(layer.data, uv):
            loop.uv = value
        obj = bpy.data.objects.new(f"Surface_{index}", mesh)
        obj.parent = group_nodes[group]
        scene.collection.objects.link(obj)
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT / f"blender-{kind}.glb"), use_selection=True,
        export_format="GLB", export_animations=False, export_yup=True,
        export_normals=True, export_materials="EXPORT",
    )
    (OUTPUT / f"blender-{kind}.json").write_text(json.dumps(info, separators=(",", ":")), encoding="utf-8")
    print(f"DISPLAY EXPORT {kind}: {len(groups)} groups, {len(batches)} batches", flush=True)


paths = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(paths) != len(KINDS):
    raise SystemExit("Pass the metallic and PDF .blend paths after --.")
OUTPUT.mkdir(parents=True, exist_ok=True)
for kind, filename in zip(KINDS, paths):
    export(kind, Path(filename))
