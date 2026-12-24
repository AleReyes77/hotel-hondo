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

/** El mar filmado: un video con dos tomas apiladas, 528 filas de olas y 624 de sol visto desde abajo. */
export const SEA = /* glsl */ `
uniform sampler2D uSea;
vec3 waves(float x, float row){ return texture2D(uSea, vec2(x, clamp(row, 2., 525.) / 1152.)).rgb; }
vec3 sunlit(float x, float row){ return texture2D(uSea, vec2(x, (528. + clamp(row, 3., 621.)) / 1152.)).rgb; }
/* Cuánto se aparta el agua filmada de su tono medio a esa altura: rayos, burbujas y sombras reales,
   que se aplican sobre el color que toca a cada profundidad. */
vec3 play(vec3 color, vec3 filmed, float row, float amount){
  vec3 light = filmed / mix(vec3(.62, .90, .93), vec3(.21, .61, .70), pow(clamp(row / 624., 0., 1.), .8));
  color *= mix(vec3(1.), light, amount);
  /* Lo que pasa de blanco se reparte entre los canales: el sol quema, no tiñe. */
  return min(color + max(max(color.g, color.b) - .92, 0.) * .8, 1.);
}`;

/** Borde de una foto recortada, afilado al tamaño real del píxel: ni sierra ni halo. */
export const TRIM = /* glsl */ `
uniform float uEdge;
float trim(float alpha){
  float cut = (alpha - .45) / max(fwidth(alpha), .02) + .5;
  if (cut < uEdge) discard;
  return clamp(cut, 0., 1.);
}`;

/** Luz ondulada sobre la torre: dos redes de líneas que se cruzan. */
export const CAUSTIC = /* glsl */ `
float net(vec2 p, float t){
  vec2 a = p + vec2(sin(p.y * 1.3 + t), cos(p.x * 1.1 - t * .8)) * .55;
  vec2 b = p * 1.35 + vec2(cos(p.y * .9 - t * .7), sin(p.x * 1.4 + t * .9)) * .6;
  float u = abs(sin(a.x * 1.6) * cos(a.y * 1.5)), w = abs(sin(b.x * 1.3 + 1.) * cos(b.y * 1.7));
  return pow(1. - min(u, w), 9.);
}`;
