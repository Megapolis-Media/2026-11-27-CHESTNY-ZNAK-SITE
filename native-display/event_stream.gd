extends Node

signal packet(event: String, data: Dictionary)
signal disconnected

const STREAM := "/api/event/stream"
const CHUNK_LIMIT := 262144
const RETRY_DELAY := 0.8
const STREAM_TIMEOUT := 18.0
const LF := 10

var client := HTTPClient.new()
var port := 8787
var started := false
var requested := false
var connected := false
var buffer := PackedByteArray()
var retry_at := 0.0
var last_packet_at := 0.0


func start(local_port: int) -> void:
	port = local_port
	started = true


func _process(_delta: float) -> void:
	if not started:
		return
	var now := Time.get_ticks_msec() / 1000.0
	var status := client.get_status()
	if status == HTTPClient.STATUS_DISCONNECTED:
		if requested or connected:
			reconnect(now)
			return
		if now >= retry_at:
			retry_at = now + RETRY_DELAY
			if client.connect_to_host("127.0.0.1", port) != OK:
				reconnect(now)
		return

	if client.poll() != OK:
		reconnect(now)
		return

	match client.get_status():
		HTTPClient.STATUS_CONNECTED:
			if not requested:
				requested = true
				last_packet_at = now
				if client.request(HTTPClient.METHOD_GET, STREAM, ["Accept: text/event-stream"]) != OK:
					reconnect(now)
			elif now - last_packet_at > STREAM_TIMEOUT:
				reconnect(now)
		HTTPClient.STATUS_BODY:
			if not connected:
				if client.get_response_code() != 200:
					reconnect(now)
					return
				connected = true
			for i in range(8):
				var chunk := client.read_response_body_chunk()
				if chunk.is_empty():
					break
				last_packet_at = now
				buffer.append_array(chunk)
				if buffer.size() > CHUNK_LIMIT:
					reconnect(now)
					return
				extract_events()
			if now - last_packet_at > STREAM_TIMEOUT:
				reconnect(now)
		HTTPClient.STATUS_CANT_CONNECT, HTTPClient.STATUS_CANT_RESOLVE, HTTPClient.STATUS_CONNECTION_ERROR, HTTPClient.STATUS_TLS_HANDSHAKE_ERROR:
			reconnect(now)


func extract_events() -> void:
	var pos := buffer.find(LF)
	while pos >= 0 and pos + 1 < buffer.size():
		if buffer[pos + 1] == LF:
			var message := buffer.slice(0, pos).get_string_from_utf8()
			buffer = buffer.slice(pos + 2)
			emit_message(message)
			pos = buffer.find(LF)
		else:
			pos = buffer.find(LF, pos + 1)


func emit_message(message: String) -> void:
	var event := ""
	var lines := PackedStringArray()
	for line in message.split("\n"):
		if line.begins_with("event:"):
			event = line.substr(6).strip_edges()
		elif line.begins_with("data:"):
			lines.append(line.substr(5).strip_edges())
	if event != "state" and event != "audio":
		return
	var data: Variant = JSON.parse_string("\n".join(lines))
	if data is Dictionary:
		packet.emit(event, data)


func reconnect(now: float) -> void:
	if connected:
		disconnected.emit()
	client.close()
	requested = false
	connected = false
	buffer.clear()
	retry_at = now + RETRY_DELAY
