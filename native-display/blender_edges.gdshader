shader_type spatial;

uniform vec4 metal_color : source_color = vec4(0.65, 0.68, 0.74, 1.0);
uniform vec4 glow_color : source_color = vec4(1.0, 0.77, 0.20, 1.0);
uniform float metalness = 0.66;
uniform float roughness = 0.23;
uniform float focus = 0.0;
uniform float glow_strength = 1.36;
global uniform float tree_time;
varying vec3 world_position;

float hash_cell(vec3 p) {
	return fract(sin(dot(mod(p, 289.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

float field(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash_cell(i), hash_cell(i + vec3(1,0,0)), f.x),
		    mix(hash_cell(i + vec3(0,1,0)), hash_cell(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(hash_cell(i + vec3(0,0,1)), hash_cell(i + vec3(1,0,1)), f.x),
		    mix(hash_cell(i + vec3(0,1,1)), hash_cell(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 distance_to_edge = min(UV, 1.0 - UV);
	float corner = 1.0 - smoothstep(0.03, 0.35, length(distance_to_edge));
	float edge = 1.0 - smoothstep(0.015, 0.17, min(distance_to_edge.x, distance_to_edge.y));
	vec3 travel = vec3(cos(tree_time * 1.57) * 0.75, sin(tree_time * 1.57), 0.34);
	float moving = field(world_position * 3.2 + travel);
	float local = field(world_position * 16.0 - travel * 0.6);
	float patch = max(corner * (0.25 + 0.75 * moving), edge * smoothstep(0.50, 0.80, local) * 0.55);
	vec3 gold = mix(glow_color.rgb, vec3(1.0, 0.92, 0.62), moving * 0.38);
	ALBEDO = mix(metal_color.rgb, gold, clamp(patch * 0.39, 0.0, 0.5)) * (1.0 + focus * 0.75);
	METALLIC = metalness;
	ROUGHNESS = roughness;
	EMISSION = gold * patch * glow_strength * (0.35 + moving) * (1.0 + focus);
}
