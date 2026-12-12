extends Node3D

const EVENT_STREAM = preload("res://event_stream.gd")
const OVERLAYS = preload("res://overlays.gd")
const EDGE_SHADER = preload("res://blender_edges.gdshader")
const SNOW_SHADER = preload("res://blender_snow.gdshader")
const STUDIO = preload("res://assets/studio.hdr")
const TRANSITION := 0.28
const VARIANTS := ["metal", "pdf"]
const MODE_NAMES := {"calm": "Фон", "scan": "Сканирование", "dance": "Танец",
	"drawing": "Выделение сектора", "result": "Результат"}

var variants := {}
var current := "metal"
var mode := "calm"
var sector := 0
var clock := 0.0
var phase_start := 0.0
var blend_start := {}
var revision := -1
var remote_connected := false
var last_state := {"mode": "calm"}
var camera: Camera3D
var environment: Environment
var overlays: OVERLAYS
var status: Label
var goal_yaw := 0.0
var view_yaw := 0.0
var goal_zoom := 1.0
var view_zoom := 1.0
var dragging := false
var trace := false
var demo_tick := -1
var profile_tick := 0.0
var ready_to_control := false


func _ready() -> void:
	var args := OS.get_cmdline_user_args()
	trace = "--trace-motion" in args
	var demo := "--record-demo" in args
	var lab := demo or "--lab" in args
	RenderingServer.global_shader_parameter_set("tree_time", 0.0)
	configure_studio()
	for kind in VARIANTS:
		if not load_variant(kind):
			get_tree().quit(1)
			return
	var layer := CanvasLayer.new()
	add_child(layer)
	overlays = OVERLAYS.new()
	layer.add_child(overlays)
	overlays.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	if lab:
		build_lab(layer)
	var initial := "pdf" if "--variant=pdf" in args else "metal"
	pick_variant(initial)
	demo_tick = 0 if demo else -1
	if not demo:
		var stream = EVENT_STREAM.new()
		stream.packet.connect(on_packet)
		stream.disconnected.connect(on_disconnected)
		add_child(stream)
		stream.start(port_from(args))
	ready_to_control = true
	print("BLENDER_DISPLAY_READY variants=metal,pdf")
	for arg in args:
		if arg.begins_with("--capture="):
			capture.call_deferred(arg.substr(10))


func load_variant(kind: String) -> bool:
	var config_path := "res://assets/blender-%s.json" % kind
	var model_path := "res://assets/blender-%s.glb" % kind
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(config_path))
	var asset := load(model_path) as PackedScene
	if not data is Dictionary or asset == null:
		push_error("Missing or unreadable Blender display asset: " + kind)
		return false
	var root := asset.instantiate() as Node3D
	add_child(root)
	root.hide()
	var rigs := {}
	var materials := {}
	for child in root.find_children("Rig_*", "Node3D", true, false):
		var key := String(child.name).trim_prefix("Rig_")
		rigs[key] = child
		materials[key] = []
		var cache := {}
		for mesh_node in child.find_children("*", "MeshInstance3D", true, false):
			var surface := mesh_node as MeshInstance3D
			for i in surface.mesh.get_surface_count():
				var source := surface.get_active_material(i) as StandardMaterial3D
				if source == null:
					continue
				var id := source.get_instance_id()
				if not cache.has(id):
					cache[id] = prepare_material(source, kind)
					materials[key].append(cache[id])
				surface.set_surface_override_material(i, cache[id].material)
	for i in range(1, 6):
		if not rigs.has("shelf_%d" % i):
			push_error("Missing Blender tier %d in %s" % [i, kind])
			return false
	var floor := create_snow(kind, data)
	root.add_child(floor)
	var rest := {}
	for key in rigs:
		rest[key] = rigs[key].transform
	var mesh_count := root.find_children("*", "MeshInstance3D", true, false).size()
	variants[kind] = {"root":root, "rigs":rigs, "materials":materials, "rest":rest, "data":data}
	print("BLENDER_ASSET ", kind, " meshes=", mesh_count, " rigs=", rigs.size())
	return true


func prepare_material(source: StandardMaterial3D, kind: String) -> Dictionary:
	var name := String(source.resource_name)
	if name.begins_with("GLOW_"):
		var glint := ShaderMaterial.new()
		glint.shader = EDGE_SHADER
		glint.set_shader_parameter("metal_color", source.albedo_color)
		glint.set_shader_parameter("metalness", source.metallic)
		glint.set_shader_parameter("roughness", maxf(0.13, source.roughness))
		glint.set_shader_parameter("glow_strength", 1.56 if kind == "metal" else 1.83)
		return {"material": glint}
	var native := source.duplicate() as StandardMaterial3D
	return {"material":native, "albedo":native.albedo_color, "emission":native.emission_energy_multiplier}


func vector(value: Array) -> Vector3:
	return Vector3(float(value[0]), float(value[1]), float(value[2]))


func quaternion(value: Array) -> Quaternion:
	return Quaternion(float(value[0]), float(value[1]), float(value[2]), float(value[3])).normalized()


func camera_orientation(view: Dictionary) -> Quaternion:
	# The export changes Blender's world up-axis. A camera's local -Z remains its view direction.
	return quaternion(view.orientation) * Quaternion(Vector3.RIGHT, -PI * .5)


func create_snow(kind: String, data: Dictionary) -> MeshInstance3D:
	var plane := PlaneMesh.new()
	plane.size = Vector2(100, 100)
	var snow := MeshInstance3D.new()
	snow.mesh = plane
	snow.position.y = float(data.ground)
	snow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var material := ShaderMaterial.new()
	material.shader = SNOW_SHADER
	var view: Dictionary = data.camera
	var basis := Basis(camera_orientation(view))
	material.set_shader_parameter("snow_image", load("res://assets/%s-snow.png" % kind))
	material.set_shader_parameter("projector_position", vector(view.position))
	material.set_shader_parameter("projector_right", basis.x)
	material.set_shader_parameter("projector_up", basis.y)
	material.set_shader_parameter("projector_back", basis.z)
	material.set_shader_parameter("projector_scale",
		Vector2(float(view.focal) / 36.0, 0.5 / tan(deg_to_rad(float(view.fov)) * .5)))
	material.set_shader_parameter("top_crop", float(data.snow_top))
	snow.material_override = material
	return snow


func configure_studio() -> void:
	camera = Camera3D.new()
	camera.near = .06
	camera.far = 150.0
	camera.keep_aspect = Camera3D.KEEP_HEIGHT
	add_child(camera)
	camera.make_current()
	var panorama := PanoramaSkyMaterial.new()
	panorama.panorama = STUDIO
	var sky := Sky.new()
	sky.sky_material = panorama
	sky.radiance_size = Sky.RADIANCE_SIZE_256
	environment = Environment.new()
	environment.sky = sky
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color("#606262")
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	environment.ambient_light_energy = .42
	environment.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	environment.tonemap_exposure = .69
	environment.glow_enabled = true
	environment.glow_intensity = .35
	environment.glow_hdr_threshold = .94
	environment.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	environment.ssao_enabled = true
	environment.ssao_intensity = .75
	environment.ssao_radius = .44
	var world := WorldEnvironment.new()
	world.environment = environment
	add_child(world)
	studio_light(Vector3(-37, -28, 12), Color("#fff1d2"), .94, true)
	studio_light(Vector3(-29, 48, 0), Color("#e0e9ff"), .43, false)
	studio_light(Vector3(-25, 173, 0), Color("#fff0b5"), .67, false)


func studio_light(angles: Vector3, color: Color, energy: float, shadows: bool) -> void:
	var lamp := DirectionalLight3D.new()
	lamp.rotation_degrees = angles
	lamp.light_color = color
	lamp.light_energy = energy
	lamp.shadow_enabled = shadows
	lamp.directional_shadow_max_distance = 23.0
	add_child(lamp)


func pick_variant(kind: String) -> void:
	for key in variants:
		variants[key].root.visible = key == kind
	current = kind
	goal_yaw = 0
	view_yaw = 0
	goal_zoom = 1
	view_zoom = 1
	blend_start.clear()
	update_camera()
	print("BLENDER_VARIANT ", current)
	update_hud()


func apply_state(state: Dictionary) -> void:
	var next_mode := String(state.get("mode", "calm"))
	var raw: Variant = state.get("sector")
	sector = clampi(int(raw),1,5) if raw is int or raw is float else 0
	if next_mode != mode:
		phase_start = clock
		blend_start.clear()
		var rigs: Dictionary = variants[current].rigs
		for key in rigs:
			blend_start[key] = rigs[key].transform
	mode = next_mode
	last_state = state
	overlays.read_state(state)
	if trace or demo_tick >= 0:
		print("BLENDER_MODE ", current, " ", mode, " sector=", sector)
	update_hud()


func on_packet(event: String, value: Dictionary) -> void:
	if event == "audio":
		overlays.read_audio(value)
		return
	var sequence := int(value.get("revision", -1))
	if sequence <= revision:
		return
	revision = sequence
	remote_connected = true
	apply_state(value)
	var brightness: Variant = value.get("backgroundBrightness")
	if brightness is int or brightness is float:
		var factor := clampf((float(brightness) - 54) / 100, -.48, .42)
		environment.background_color = Color("#606262").lightened(factor)


func on_disconnected() -> void:
	revision = -1
	remote_connected = false
	update_hud()


func update_motion(delta: float) -> void:
	var active: Dictionary = variants[current]
	var when := maxf(clock - phase_start, 0)
	var transition := smoothstep(0.0, TRANSITION, when)
	var dancing: bool = mode == "dance"
	if current == "metal":
		var motion: Dictionary = active.data.motion
		var clip: Dictionary = motion.clips.dance if dancing else motion.clips.idle
		var len_s := float(clip.duration)
		var t := minf(when, len_s) if dancing else fposmod(clock, len_s)
		var frames: Array = clip.frames
		var n_frames := frames.size() - 1
		var frame := t / len_s * n_frames
		var first := mini(floori(frame), n_frames)
		var second := mini(first + 1, n_frames)
		var fade_loop := smoothstep(len_s - .17, len_s, t) if not dancing else 0.0
		for i in motion.rig.size():
			var key: String = motion.rig[i]
			var pose := snapshot(frames[first], i).interpolate_with(snapshot(frames[second], i), frame - first)
			if fade_loop > 0:
				pose = pose.interpolate_with(snapshot(frames[0], i), fade_loop)
			place_rig(active, key, pose, transition)
	else:
		for i in range(1, 6):
			var key := "shelf_%d" % i
			var base: Transform3D = active.rest[key]
			var progress := clampf(when / 5.0, 0, 1)
			var weight := sin(progress * PI) if dancing else 0.0
			var bend := sin(clock * 1.15 - i * .72) * .007 + sin(when * 3.9 - i * .34) * weight * .087
			var pose := base.rotated(Vector3.UP, bend)
			pose.origin.x += sin(when * 4.1 - i * .50) * weight * (.14 - i * .016)
			pose.origin.y += pow(sin(when * 3.6 - i * .67), 2) * weight * .093
			place_rig(active, key, pose, transition)
		if active.rigs.has("crown"):
			var crown: Transform3D = active.rest.crown
			crown.origin.x += sin(when * 4.1 - .5) * (sin(clampf(when / 5,0,1)*PI) if dancing else 0) * .12
			place_rig(active, "crown", crown, transition)
	update_focus(active, delta)


func snapshot(row: Array, index: int) -> Transform3D:
	var i := index * 7
	var pos := Vector3(row[i], row[i + 1], row[i + 2])
	var rot := Quaternion(row[i+3], row[i+4], row[i+5], row[i+6]).normalized()
	return Transform3D(Basis(rot), pos)


func place_rig(active: Dictionary, key: String, pose: Transform3D, amount: float) -> void:
	if active.rigs.has(key):
		var start: Transform3D = blend_start.get(key, active.rest[key])
		active.rigs[key].transform = start.interpolate_with(pose, amount)


func update_focus(active: Dictionary, delta: float) -> void:
	var show_focus: bool = sector > 0 and mode in ["drawing", "result"]
	for i in range(1,6):
		var target := (0.50 if i == sector else -.61) if show_focus else 0.0
		for entry in active.materials["shelf_%d" % i]:
			var mat: Material = entry.material
			var now := move_toward(float(entry.get("focus", 0.0)), target, delta * 3.3)
			if is_equal_approx(now, float(entry.get("focus", 0.0))):
				continue
			entry.focus = now
			if mat is ShaderMaterial:
				mat.set_shader_parameter("focus", now)
			else:
				var color: Color = entry.albedo
				mat.albedo_color = Color(color.r * (1 + now), color.g * (1 + now * .9), color.b * (1 + now * .8))
				mat.emission_energy_multiplier = float(entry.emission) * (1 + now)


func update_camera() -> void:
	var active: Dictionary = variants[current].data
	var view: Dictionary = active.camera
	var original := vector(view.position)
	var aim := Vector3(0, float(active.height) * .48, 0)
	var turn := Quaternion(Vector3.UP, view_yaw)
	camera.position = aim + (turn * (original - aim))
	camera.quaternion = turn * camera_orientation(view)
	camera.fov = float(view.fov) * view_zoom
	var baseline := -0.33 if current == "metal" else 0.0
	camera.v_offset = baseline


func _process(delta: float) -> void:
	if not ready_to_control:
		return
	clock += delta
	RenderingServer.global_shader_parameter_set("tree_time", clock)
	view_yaw = lerpf(view_yaw, goal_yaw, 1 - exp(-delta * 9))
	view_zoom = lerpf(view_zoom, goal_zoom, 1 - exp(-delta * 10))
	update_camera()
	update_motion(delta)
	if demo_tick >= 0:
		run_demo()
	if trace and clock >= profile_tick:
		profile_tick = clock + 1.0
		print("BLENDER_LIVE ", current, " ", mode, " fps=", Engine.get_frames_per_second())


func build_lab(layer: CanvasLayer) -> void:
	var pane := PanelContainer.new()
	layer.add_child(pane)
	pane.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	pane.offset_left = 16
	pane.offset_right = -16
	pane.offset_top = -112
	pane.offset_bottom = -13
	var column := VBoxContainer.new()
	pane.add_child(column)
	var actions := HBoxContainer.new()
	column.add_child(actions)
	button(actions, "Металл", func() -> void: pick_variant("metal"))
	button(actions, "По PDF", func() -> void: pick_variant("pdf"))
	button(actions, "Фон", func() -> void: apply_state({"mode":"calm"}))
	button(actions, "Скан", func() -> void: apply_state({"mode":"scan"}))
	button(actions, "Танец", func() -> void: apply_state({"mode":"dance"}))
	button(actions, "Сектор 3", func() -> void: apply_state({"mode":"drawing","sector":3}))
	status = Label.new()
	status.add_theme_font_size_override("font_size", 17)
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	column.add_child(status)


func button(row: HBoxContainer, text: String, action: Callable) -> void:
	var item := Button.new()
	item.text = text
	item.custom_minimum_size = Vector2(0, 43)
	item.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	item.pressed.connect(action)
	row.add_child(item)


func update_hud() -> void:
	if status == null:
		return
	var title := "Металлическая ёлка" if current == "metal" else "Реконструкция по PDF"
	status.text = title + " · " + String(MODE_NAMES.get(mode, mode))
	if remote_connected:
		status.text += " · Пульт подключён"


func _unhandled_input(event: InputEvent) -> void:
	if not ready_to_control:
		return
	if event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			dragging = event.pressed
		elif event.pressed and event.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]:
			goal_zoom = clampf(goal_zoom + (-.075 if event.button_index == MOUSE_BUTTON_WHEEL_UP else .075), .66, 1.23)
	if event is InputEventMouseMotion and dragging:
		goal_yaw = clampf(goal_yaw - event.relative.x * .006, -.80, .80)
	if event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_1: pick_variant("metal")
			KEY_2: pick_variant("pdf")
			KEY_R: restore_view()
			KEY_F:
				var full := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
				DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if full else DisplayServer.WINDOW_MODE_FULLSCREEN)


func restore_view() -> void:
	goal_yaw = 0.0
	goal_zoom = 1.0


func run_demo() -> void:
	var schedule := [0.8, 2.2, 3.8, 8.25, 9.5, 10.1, 11.6, 12.9, 14.0, 17.3, 18.3]
	if demo_tick >= schedule.size() or clock < schedule[demo_tick]:
		return
	match demo_tick:
		0: goal_yaw = .25
		1: apply_state({"mode":"scan"})
		2: apply_state({"mode":"dance"})
		3: apply_state({"mode":"drawing", "sector":3})
		4: apply_state({"mode":"calm"})
		5: pick_variant("pdf")
		6: goal_yaw = -.28
		7: apply_state({"mode":"drawing", "sector":4})
		8: apply_state({"mode":"dance"})
		9:
			apply_state({"mode":"calm"})
			restore_view()
		10: get_tree().quit()
	demo_tick += 1


func port_from(args: PackedStringArray) -> int:
	for arg in args:
		if arg.begins_with("--port=") and arg.substr(7).is_valid_int():
			return clampi(int(arg.substr(7)), 1, 65535)
	return 8787


func capture(path: String) -> void:
	await get_tree().create_timer(1.0).timeout
	await RenderingServer.frame_post_draw
	var result := get_viewport().get_texture().get_image().save_png(path)
	print("BLENDER_CAPTURE ", path, " err=", result)
	get_tree().quit(0 if result == OK else 1)
