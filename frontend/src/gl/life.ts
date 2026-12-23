import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh,
  Matrix4, Mesh, PlaneGeometry, Points, ShaderMaterial, SphereGeometry,
} from "three";
import type { Shared } from "./backdrop.ts";
import { NOISE, WATER } from "./chunks.ts";

/** Generador con semilla: la escena es la misma en cada visita. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/* ---------------------------------------------------------------------------- Peces */

/** Un pez de pocas caras: anillos elípticos de la nariz a la cola y una aleta plana. */
function fishGeometry(): BufferGeometry {
  const rings = [[0.5, 0.01], [0.38, 0.085], [0.18, 0.125], [-0.05, 0.12], [-0.26, 0.07], [-0.4, 0.028]] as const;
  const sides = 6;
  const position: number[] = [];
  const index: number[] = [];
  for (const [x, r] of rings) {
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      position.push(x, Math.sin(a) * r, Math.cos(a) * r * 0.42);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * sides + s, b = i * sides + ((s + 1) % sides), c = a + sides, d = b + sides;
      index.push(a, c, b, b, c, d);
    }
  }
  const tail = position.length / 3;
  position.push(-0.38, 0, 0, -0.6, 0.13, 0, -0.53, 0, 0, -0.6, -0.13, 0);
  index.push(tail, tail + 1, tail + 2, tail, tail + 2, tail + 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function createFish(shared: Shared, count: number): InstancedMesh {
  const random = seeded(7);
  /* centro y (profundidad), radio de la ronda, velocidad, fase */
  const schools = [[-4.5, 7.5, 0.16, 0], [-9.5, 8.5, -0.12, 2], [-13.2, 7.2, 0.13, 4.2], [-17.2, 9, -0.1, 1.2], [-3, 13, 0.1, 3.4], [-1.3, 7.6, 0.15, -1]];
  const geometry = fishGeometry();
  const school = new Float32Array(count * 4);
  const offset = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const [y, radius, speed, phase] = schools[i % schools.length]! as [number, number, number, number];
    // El último grupo no va en cardumen: rodea la torre entera y se ve por las ventanas de la portada.
    const loose = phase < 0;
    school.set([y, radius, speed, loose ? random() * Math.PI * 2 : phase], i * 4);
    const spread = Math.cbrt(random()) * 2;
    const a = random() * Math.PI * 2, b = Math.acos(2 * random() - 1);
    offset.set([Math.sin(b) * Math.cos(a) * spread, Math.cos(b) * spread * (loose ? 0.3 : 0.6), Math.sin(b) * Math.sin(a) * spread, random()], i * 4);
  }
  geometry.setAttribute("aSchool", new InstancedBufferAttribute(school, 4));
  geometry.setAttribute("aOffset", new InstancedBufferAttribute(offset, 4));

  const material = new ShaderMaterial({
    uniforms: shared,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSchool, aOffset;
      uniform float uTime, uDepth, uAspect;
      uniform vec3 uRay;
      varying vec3 vWorld, vNormalW; varying float vFlash, vUp, vShade;
      vec3 path(float t){
        float a = t * aSchool.z + aSchool.w + aOffset.x * .16;
        float r = aSchool.y + aOffset.z + sin(t * .31 + aOffset.w * 9.) * .35;
        float y = aSchool.x + aOffset.y + sin(t * .24 + aSchool.w * 3.) * 1.1 + sin(t * .9 + aOffset.w * 20.) * .12;
        return vec3(cos(a) * r, y, sin(a) * r);
      }
      void main(){
        vec3 here = path(uTime), next = path(uTime + .12);
        /* Se apartan del cursor: distancia del pez a la línea de la mirada. */
        vec3 to = here - cameraPosition;
        vec3 away = to - uRay * dot(to, uRay);
        float near = length(away);
        here += normalize(away + 1e-4) * smoothstep(2.4, 0., near) * 1.5;

        vec3 f = normalize(next - path(uTime));
        vec3 s = normalize(cross(f, vec3(0., 1., 0.))), u = cross(s, f);
        vec3 p = position;
        p.z += sin(p.x * 5. - uTime * 11. - aOffset.w * 40.) * .075 * smoothstep(.35, -.6, p.x);
        float size = .5 + aOffset.w * .38;
        vec3 world = here + (f * p.x + u * p.y + s * p.z) * size;
        vNormalW = f * normal.x + u * normal.y + s * normal.z;
        vWorld = world; vUp = p.y * 8.;
        vFlash = smoothstep(.93, 1., sin(uTime * .8 + aOffset.w * 50. + aOffset.x * 2.));
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
        /* Del lado del texto de cada habitación, los peces pasan en penumbra. */
        vShade = smoothstep(.25, -.45, gl_Position.x / gl_Position.w) * smoothstep(6.8, 8., uDepth) * step(1., uAspect);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vNormalW; varying float vFlash, vUp, vShade;
      ${WATER}
      void main(){
        float depth = -vWorld.y;
        vec3 tint = water(max(depth * .6 - 1., 0.));
        vec3 back = tint * .38, belly = tint * 1.15 + .12;
        vec3 color = mix(belly, back, smoothstep(-.35, .55, vUp));
        color += vFlash * vec3(.7, .85, .85) * .7 * (1. - vShade);
        color = mix(color, water(depth + 5.), vShade * .72);
        gl_FragColor = vec4(fog(color, vWorld, .042), 1.);
      }`,
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------------------------------------------------------------------- Manta */

export function createManta(shared: Shared): Mesh {
  const geometry = new PlaneGeometry(2, 1, 44, 18);
  const p = geometry.attributes.position as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const span = p.getX(i), chord = p.getY(i) + 0.5; // 0 = cola, 1 = cabeza
    const s = Math.abs(span);
    const front = 0.62 - s ** 1.35 * 0.62 + (s < 0.16 ? Math.cos((s / 0.16) * Math.PI * 0.5) * 0.1 : 0);
    const back = -0.5 + s ** 0.75 * 0.36;
    const z = back + (front - back) * chord;
    const body = Math.exp(-((s * 4.2) ** 2)) * 0.13 * Math.sin(chord * Math.PI);
    p.setXYZ(i, span * 1.75, body, z * 1.15);
  }
  geometry.computeVertexNormals();
  const material = new ShaderMaterial({
    uniforms: shared,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld, vNormalW, vLocal;
      void main(){
        vec3 p = position; float s = abs(p.x) / 1.75;
        float beat = uTime * 1.25;
        p.y += sin(beat - s * 1.5) * pow(s, 1.7) * .75 + sin(beat) * -.08;
        p.x *= 1. - pow(s, 2.) * .10 * (1. + sin(beat));
        vLocal = position;
        float a = uTime * .085 + 1.1;
        vec3 center = vec3(cos(a) * 8.6, -25.4 + sin(uTime * .13) * 1.2, sin(a) * 8.6);
        vec3 f = vec3(-sin(a), .06 * cos(uTime * .13), cos(a));
        vec3 side = normalize(cross(vec3(0., 1., 0.), f)); vec3 up = cross(f, side);
        float roll = .38; vec3 r = side * cos(roll) + up * sin(roll); vec3 u = up * cos(roll) - side * sin(roll);
        vec3 world = center + (r * p.x + u * p.y + f * p.z) * 1.7;
        vNormalW = r * normal.x + u * normal.y + f * normal.z; vWorld = world;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vNormalW, vLocal;
      ${NOISE}${WATER}
      void main(){
        vec3 n = normalize(vNormalW);
        bool above = (dot(n, cameraPosition - vWorld) > 0.) == (n.y > 0.);
        vec3 tint = water(9.);
        float edge = smoothstep(.55, .95, abs(vLocal.x) / 1.75);
        vec3 top = tint * (.20 + .5 * max(abs(n.y), 0.)) + tint * .5 * smoothstep(.12, .3, abs(vLocal.x)) * smoothstep(.5, .3, abs(vLocal.x)) * smoothstep(.05, .4, vLocal.z);
        vec3 belly = mix(vec3(.62, .80, .86), tint * .3, edge) * (.75 + .25 * noise(vLocal.xz * 9.));
        gl_FragColor = vec4(fog(above ? top : belly, vWorld, .034 + uVeil * .085), 1.);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------------------------------------------------------------------- Medusas */

export function createJellies(shared: Shared, count: number): Group {
  const random = seeded(21);
  const group = new Group();
  const data = new Float32Array(count * 4); // posición y tamaño
  const tone = new Float32Array(count * 2); // fase y color
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + random() * 0.8;
    const r = 5 + random() * 5.5;
    data.set([Math.cos(a) * r, -27.5 - random() * 5.5, Math.sin(a) * r, 0.42 + random() * 0.55], i * 4);
    tone.set([random() * 6.28, random()], i * 2);
  }
  const common = {
    uniforms: shared, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  } as const;
  const drift = /* glsl */ `
    attribute vec4 aPlace; attribute vec2 aTone; uniform float uTime;
    varying vec3 vWorld; varying float vTone, vAlong;
    float pulse(){ float t = fract(uTime * .22 + aTone.x); return smoothstep(0., .22, t) * smoothstep(1., .3, t); }
    vec3 float_(){ return aPlace.xyz + vec3(sin(uTime * .11 + aTone.x) * .9, sin(uTime * .17 + aTone.x * 2.) * 1.1 + pulse() * .18, cos(uTime * .09 + aTone.x) * .9); }`;
  const color = /* glsl */ `
    vec3 tone(float t){ return t < .55 ? vec3(.36, .92, .90) : (t < .82 ? vec3(.50, .62, 1.) : vec3(1., .84, .36)); }`;

  const bell = new SphereGeometry(1, 30, 16, 0, Math.PI * 2, 0, Math.PI * 0.56);
  bell.setAttribute("aPlace", new InstancedBufferAttribute(data, 4));
  bell.setAttribute("aTone", new InstancedBufferAttribute(tone, 2));
  const bells = new InstancedMesh(bell, new ShaderMaterial({
    ...common,
    vertexShader: /* glsl */ `
      ${drift}
      varying vec3 vNormalW; varying float vRib;
      void main(){
        vec3 p = position; float low = 1. - smoothstep(-.2, 1., p.y); float k = pulse();
        p.xz *= 1. - k * .30 * low; p.y = p.y * (.74 + k * .16) - low * low * .06;
        float a = atan(p.z, p.x); p.xz *= 1. + .035 * cos(a * 16.) * low;
        vRib = cos(a * 16.); vAlong = low; vTone = aTone.y;
        vNormalW = normalize(vec3(position.x, position.y * 1.3, position.z));
        vWorld = float_() + p * aPlace.w;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vNormalW; varying float vTone, vAlong, vRib;
      ${color}
      void main(){
        float rim = pow(1. - abs(dot(normalize(vNormalW), normalize(cameraPosition - vWorld))), 1.9);
        float glow = rim * .62 + .07 + smoothstep(.55, 1., vRib) * vAlong * .16 + smoothstep(.88, 1., vAlong) * .35;
        gl_FragColor = vec4(tone(vTone) * glow * exp(-distance(cameraPosition, vWorld) * .045), 1.);
      }`,
  }), count);

  const threads = 9;
  const ribbon = new PlaneGeometry(0.035, 1, 1, 26).translate(0, -0.5, 0);
  const place = new Float32Array(count * threads * 4), tones = new Float32Array(count * threads * 2), root = new Float32Array(count * threads * 2);
  for (let i = 0; i < count * threads; i++) {
    const jelly = Math.floor(i / threads);
    place.set(data.subarray(jelly * 4, jelly * 4 + 4), i * 4);
    tones.set(tone.subarray(jelly * 2, jelly * 2 + 2), i * 2);
    root.set([((i % threads) / threads) * Math.PI * 2, 2.2 + random() * 2.6], i * 2);
  }
  ribbon.setAttribute("aPlace", new InstancedBufferAttribute(place, 4));
  ribbon.setAttribute("aTone", new InstancedBufferAttribute(tones, 2));
  ribbon.setAttribute("aRoot", new InstancedBufferAttribute(root, 2));
  const ribbons = new InstancedMesh(ribbon, new ShaderMaterial({
    ...common,
    vertexShader: /* glsl */ `
      ${drift}
      attribute vec2 aRoot;
      void main(){
        float along = -position.y; vAlong = along; vTone = aTone.y;
        float r = (.62 - pulse() * .18) * (1. - along * .35);
        vec3 p = vec3(cos(aRoot.x) * r, -.08 - along * aRoot.y, sin(aRoot.x) * r);
        float w = uTime * 1.1 + aTone.x * 3. + aRoot.x;
        p.x += sin(w - along * 5.) * .26 * along; p.z += cos(w * .8 - along * 4.) * .26 * along;
        vec3 world = float_() + p * aPlace.w;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        world += right * position.x * (1. - along * .7);
        vWorld = world;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld; varying float vTone, vAlong;
      ${color}
      void main(){ gl_FragColor = vec4(tone(vTone) * pow(1. - vAlong, 1.2) * .5 * exp(-distance(cameraPosition, vWorld) * .05), 1.); }`,
  }), count * threads);
  for (const mesh of [bells, ribbons]) {
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    group.add(mesh);
  }
  return group;
}

/* ---------------------------------------------------------------------------- Partículas */

/** Nieve marina, burbujas y plancton que se enciende junto al cursor, en una sola llamada de dibujo. */
export function createDrift(shared: Shared, count: number): Points {
  const random = seeded(99);
  const position = new Float32Array(count * 3), kind = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    position.set([random() * 22, random() * 16, random() * 22], i * 3);
    kind.set([random() < 0.09 ? 1 : 0, random()], i * 2); // 1 = burbuja
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("aKind", new BufferAttribute(kind, 2));
  const points = new Points(geometry, new ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aKind;
      uniform float uTime, uPixel, uDepth;
      uniform vec3 uRay;
      varying float vAlpha, vBubble, vGlow;
      void main(){
        vec3 box = vec3(22., 16., 22.);
        vec3 p = position;
        p.y += aKind.x > .5 ? uTime * (.7 + aKind.y * .8) : uTime * -.05;
        p.x += sin(uTime * (.2 + aKind.x) + aKind.y * 30.) * .22;
        /* La nube acompaña a la cámara y se repite: nunca se acaba y siempre son las mismas. */
        p = mod(p - cameraPosition + box * .5, box) - box * .5 + cameraPosition;
        vec4 mv = viewMatrix * vec4(p, 1.);
        vec3 to = p - cameraPosition;
        float near = length(to - uRay * dot(to, uRay));
        vGlow = smoothstep(14., 24., uDepth) * smoothstep(1.5, 0., near) * (1. - aKind.x);
        vBubble = aKind.x;
        float dist = -mv.z;
        vAlpha = smoothstep(.6, 2.5, dist) * smoothstep(12., 5., dist) * step(p.y, -.1);
        gl_PointSize = uPixel * (aKind.x > .5 ? 26. + aKind.y * 46. : 9. + aKind.y * 12. + vGlow * 22.) / dist;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha, vBubble, vGlow;
      void main(){
        vec2 c = gl_PointCoord * 2. - 1.; float r = length(c);
        if (r > 1.) discard;
        float dust = pow(1. - r, 2.);
        float ring = smoothstep(.55, .92, r) * smoothstep(1., .92, r) + smoothstep(.32, 0., distance(c, vec2(-.35, -.38))) * .8;
        vec3 color = mix(vec3(.62, .82, .84) * dust * .34, vec3(.7, .95, .95) * ring * .42, vBubble);
        color += vec3(.35, 1., .85) * dust * vGlow * 1.1;
        gl_FragColor = vec4(color * vAlpha, 1.);
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 7;
  return points;
}

/* ---------------------------------------------------------------------------- Fondo */

export function createSeabed(shared: Shared): Group {
  const group = new Group();
  const geometry = new PlaneGeometry(90, 90, 96, 96).rotateX(-Math.PI / 2);
  const floor = new Mesh(geometry, new ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      ${NOISE}
      varying vec3 vWorld; varying float vHeight;
      float ground(vec2 p){ return noise(p * .11) * 2.6 + noise(p * .33 + 4.) * .7; }
      void main(){
        vec3 p = position; float r = length(p.xz);
        vHeight = ground(p.xz) * smoothstep(3., 13., r);
        p.y += vHeight - 33.8; vWorld = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld; varying float vHeight;
      ${NOISE}${WATER}
      void main(){
        float r = length(vWorld.xz);
        float ripple = sin(vWorld.x * 3.2 + noise(vWorld.xz * .6) * 5.) * .5 + .5;
        vec3 color = water(17.) * (.55 + ripple * .16 + noise(vWorld.xz * 7.) * .16 + vHeight * .07);
        color += vec3(1., .72, .42) * exp(-r * .34) * .42;      /* luz cálida del hotel */
        gl_FragColor = vec4(fog(color, vWorld, .05), 1.);
      }`,
  }));
  group.add(floor);

  /* Gorgonias: cintas que se mecen. */
  const random = seeded(5), count = 150;
  const blade = new PlaneGeometry(0.16, 1, 1, 7).translate(0, 0.5, 0);
  const seeds = new Float32Array(count * 2);
  const plants = new InstancedMesh(blade, new ShaderMaterial({
    uniforms: shared,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec2 aSeed; uniform float uTime; varying vec3 vWorld; varying float vUp;
      void main(){
        vUp = position.y; vec3 p = position; p.x *= 1. - vUp * .75;
        vec4 w = instanceMatrix * vec4(p, 1.);
        w.x += sin(uTime * .8 + aSeed.x * 9. + vUp * 2.) * vUp * vUp * .45; w.z += cos(uTime * .6 + aSeed.y * 9.) * vUp * vUp * .3;
        vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld; varying float vUp;
      ${WATER}
      void main(){
        vec3 color = mix(water(26.), water(9.), vUp) * .8 + vec3(1., .66, .4) * exp(-length(vWorld.xz) * .3) * .35;
        gl_FragColor = vec4(fog(color, vWorld, .05), 1.);
      }`,
  }), count);
  const matrix = new Matrix4();
  for (let i = 0; i < count; i++) {
    const clump = Math.floor(i / 6), a = clump * 2.4, r = 5 + (clump % 7) * 1.5;
    const x = Math.cos(a) * r + (random() - 0.5) * 0.9, z = Math.sin(a) * r + (random() - 0.5) * 0.9;
    const tall = 0.9 + random() * 1.9;
    plants.setMatrixAt(i, matrix.makeRotationY(random() * 6).setPosition(x, -34, z).multiply(new Matrix4().makeScale(1, tall + 0.6, 1)));
    seeds.set([random(), random()], i * 2);
  }
  blade.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 2));
  plants.frustumCulled = false;
  group.add(plants);
  return group;
}
