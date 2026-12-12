shader_type spatial;
render_mode unshaded, cull_disabled, depth_prepass_alpha;

uniform sampler2D snow_image : source_color, filter_linear_mipmap;
uniform vec3 projector_position;
uniform vec3 projector_right;
uniform vec3 projector_up;
uniform vec3 projector_back;
uniform vec2 projector_scale;
uniform float top_crop = 0.0;
varying vec3 world_position;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 offset = world_position - projector_position;
	float depth = max(0.01, -dot(offset, projector_back));
	vec2 uv = vec2(
		0.5 + dot(offset, projector_right) * projector_scale.x / depth,
		0.5 - dot(offset, projector_up) * projector_scale.y / depth);
	uv.x = 1.0 - abs(fract(uv.x * 0.5) * 2.0 - 1.0);
	uv.y = (uv.y - top_crop) / (1.0 - top_crop);
	vec4 snow = texture(snow_image, clamp(uv, 0.0, 1.0));
	ALBEDO = snow.rgb * 0.73;
	ALPHA = snow.a * step(0.0, uv.y);
	ALPHA_SCISSOR_THRESHOLD = 0.06;
}
