/** Trozos de GLSL compartidos. Todo se calcula en sRGB: los colores salen tal como se eligieron. */

export const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

export const WATER = /* glsl */ `
uniform sampler2D uWater;
uniform float uSink, uVeil;
vec3 water(float depth){ return texture2D(uWater, vec2(clamp(depth / 40., .002, .998), .5)).rgb; }
/* La niebla toma el color del agua a la altura del objeto, así los fondos siempre coinciden. */
vec3 fog(vec3 color, vec3 world, float amount){
  float dist = distance(cameraPosition, world);
  return mix(color, water(uSink - world.y), 1. - exp(-dist * amount));
}`;

export const CAUSTIC = /* glsl */ `
float caustic(vec2 p, float t){
  vec2 q = p; float v = 0.;
  for (int i = 0; i < 3; i++){
    float k = float(i) + 1.;
    q = p + vec2(cos(t * (.6 / k) - q.x) + sin(t * .7 + q.y), sin(t * (.5 / k) - q.y) + cos(t * .6 + q.x));
    v += 1. / length(vec2(p.x / (sin(q.x + t) + 1e-3), p.y / (cos(q.y + t) + 1e-3)));
  }
  return clamp(pow(abs(1.1 - pow(v * .12, 1.2)), 6.), 0., 1.);
}
/* Más barata: dos redes de líneas onduladas que se cruzan. */
float net(vec2 p, float t){
  vec2 a = p + vec2(sin(p.y * 1.3 + t), cos(p.x * 1.1 - t * .8)) * .55;
  vec2 b = p * 1.35 + vec2(cos(p.y * .9 - t * .7), sin(p.x * 1.4 + t * .9)) * .6;
  float u = abs(sin(a.x * 1.6) * cos(a.y * 1.5)), w = abs(sin(b.x * 1.3 + 1.) * cos(b.y * 1.7));
  return pow(1. - min(u, w), 9.);
}`;
