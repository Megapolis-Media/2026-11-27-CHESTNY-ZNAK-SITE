extends Control

var mode := "calm"
var sector := 0
var result := 0
var result_text := ""
var since := 0.0
var voice := false
var visualizer := "spectrum"
var bins: Array = []
var signal_level := 0.0
var measured_level := 0.0
var audio_at := -5.0
var wishes: Array[String] = []
var wish_label: Label


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	wish_label = Label.new()
	wish_label.add_theme_color_override("font_color", Color("#fff1cc"))
	wish_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	wish_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	wish_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	wish_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wish_label.hide()
	add_child(wish_label)


func read_state(state: Dictionary) -> void:
	var next_mode := String(state.get("mode", "calm"))
	if mode != next_mode:
		since = 0.0
	mode = next_mode
	var next_sector: Variant = state.get("sector")
	sector = int(next_sector) if next_sector is float or next_sector is int else 0
	var number: Variant = state.get("number")
	result = int(number) if number is float or number is int else 0
	var text := String(state.get("text", ""))
	if result_text != text:
		result_text = text
		wishes = wrap_pages(text if not text.is_empty() else "Для этого номера пожелание не загружено.")
	voice = state.get("voice", false) == true or state.get("testAudio", false) == true
	visualizer = String(state.get("visualizer", "spectrum"))


func read_audio(data: Dictionary) -> void:
	var frequency: Variant = data.get("frequency")
	if frequency is Array:
		bins = frequency
	var level: Variant = data.get("level")
	if level is float or level is int:
		measured_level = clampf(float(level), 0.0, 1.0)
	audio_at = Time.get_ticks_msec() / 1000.0


func _process(delta: float) -> void:
	if wish_label == null:
		return
	since += delta
	var active := voice and Time.get_ticks_msec() / 1000.0 - audio_at < .28
	signal_level = move_toward(signal_level, measured_level if active else 0.0, delta * 4.0)
	var show_message := mode == "result" and result > 0 and since > 1.10
	wish_label.visible = show_message
	if show_message:
		var radius := size.x * .268
		var field := Vector2(radius * 1.56, radius * .62)
		var center := Vector2(size.x * .5, size.y * .50)
		wish_label.position = center + Vector2(-field.x / 2, -.040 * radius)
		wish_label.size = field
		wish_label.add_theme_font_size_override("font_size", maxi(13, roundi(size.x * .031)))
		if wishes.is_empty():
			wish_label.text = "Для этого номера пожелание не загружено."
		else:
			var page := int((since - 1.10) / 5.0) % wishes.size()
			wish_label.text = wishes[page]
	queue_redraw()


func wrap_pages(text: String) -> Array[String]:
	var pages: Array[String] = []
	var normalized := text.replace("\r", " ").replace("\n", " ")
	while normalized.length() > 105:
		var end := normalized.substr(0, 105).rfind(" ")
		if end < 56:
			end = 105
		pages.append(normalized.substr(0, end).strip_edges())
		normalized = normalized.substr(end)
	if not normalized.strip_edges().is_empty():
		pages.append(normalized.strip_edges())
	return pages


func _draw() -> void:
	if mode == "scan":
		draw_scan()
	if signal_level > .006:
		draw_signal()
	if (mode == "drawing" or mode == "result") and sector > 0:
		draw_result()


func draw_scan() -> void:
	var center := size.y * (.5 - .43 * cos(since * TAU / 3.2))
	var spread := size.y * .044
	for i in range(-15, 16):
		var alpha := (1.0 - absf(float(i)) / 16) ** 2 * .085
		var y := center + i * spread / 15
		draw_line(Vector2(0, y), Vector2(size.x, y), Color(.43, .81, 1.0, alpha), 3)
	draw_line(Vector2(0, center), Vector2(size.x, center), Color(.79, .95, 1.0, .85), 1.2)


func draw_signal() -> void:
	var warm := Color(.98, .67, .23, .5 + signal_level * .45)
	if visualizer == "orb":
		var center := size * Vector2(.5, .47)
		var radius := size.x * (.38 + signal_level * .076)
		draw_arc(center, radius, 0, TAU, 92, Color(warm, .13 + signal_level * .33), 2.0, true)
		draw_arc(center, radius - size.x * .023, .2, PI * 1.8, 92, Color(warm, .08), 1.0, true)
		return
	var cell := size.x * .0085
	for side in range(2):
		for index in range(8):
			var bin_index := mini(bins.size()-1, index * index + 3)
			var value := clampf(float(bins[bin_index]) / 255.0, 0.0, 1.0) if bin_index >= 0 else signal_level
			var height := mini(14, roundi((value * .75 + signal_level * .25) * 15))
			for j in range(height):
				var x := size.x * (.092 if side == 0 else .81) + index * cell * 1.45
				var y := size.y * .70 - j * cell * 1.60
				draw_rect(Rect2(x, y, cell, cell), warm)


func draw_result() -> void:
	var font := ThemeDB.fallback_font
	var color := Color("#ffe4a0")
	var center := size * Vector2(.5, .50)
	var radius := size.x * .268
	var label := "СЕКТОР %d" % sector
	draw_string(font, Vector2(0, size.y * .115), label, HORIZONTAL_ALIGNMENT_CENTER, size.x,
		maxi(18, roundi(size.x * .031)), color)
	draw_circle(center, radius, Color(.05, .035, .028, .95), true, -1.0, true)
	draw_arc(center, radius, 0, TAU, 96, color, 3.2, true)
	draw_arc(center, radius - 7, 0, TAU, 96, Color(.90, .60, .12, .54), 1.1, true)
	var revealed := mode == "result" and result > 0 and since >= .9
	var rolling := (sector - 1) * 180 + 1 + (int(since * 16) * 67) % 180
	var value := "%03d" % (result if revealed else rolling)
	var baseline := center.y - radius * .08 if revealed else center.y + radius * .24
	var font_size := roundi(size.x * (.089 if revealed else .151))
	draw_string(font, Vector2(0, baseline), value, HORIZONTAL_ALIGNMENT_CENTER, size.x, font_size, color)
