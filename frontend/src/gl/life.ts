import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, Group, InstancedBufferAttribute,
  InstancedMesh, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, ShaderMaterial,
  ZeroFactor, type IUniform, type Texture,
} from "three";
import type { Shared } from "./backdrop.ts";
import { NOISE, TRIM, WATER } from "./chunks.ts";

/** Generador con semilla: la escena es la misma en cada visita. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/* ---------------------------------------------------------------------------- Peces */

/** Fotos recortadas: el suavizado de bordes sale de la transparencia, y el lienzo sigue siendo opaco. */
const CUTOUT = {
  alphaToCoverage: true,
  blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
} as const;

/** Cuerpo de lente: dos caras que se inflan en el lomo y se juntan en las aletas. La foto pone el resto. */
function fishGeometry(): BufferGeometry {
  const columns = 12, rows = 6;
  const position: number[] = [];
  const index: number[] = [];
  for (const side of [1, -1]) {
    const start = position.length / 3;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) position.push(c / columns - 0.5, r / rows / 2 - 0.25, side);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const a = start + r * (columns + 1) + c, b = a + 1, d = a + columns + 1, e = d + 1;
        if (side > 0) index.push(a, b, e, a, e, d);
        else index.push(a, e, b, a, d, e);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(index);
  return geometry;
}

/** Los peces de static/img/peces.webp: celda, tamaño en metros y medio alto del cuerpo dentro de la celda. */
const JACKS = [[0, 1.05, 0.15], [1, 1.1, 0.17], [2, 0.95, 0.13], [3, 0.9, 0.15]] as const;
const BARRACUDAS = [[4, 1.75, 0.055], [5, 1.9, 0.055], [6, 1.65, 0.055]] as const;
const SURGEON = [7, 0.62, 0.2] as const;

export function createFish(shared: Shared, count: number, skins: Texture): InstancedMesh {
  const random = seeded(7);
  /* centro y (profundidad), radio de la ronda, velocidad, fase */
  const schools = [[-4.5, 7.5, 0.16, 0], [-9.5, 8.5, -0.12, 2], [-13.2, 7.2, 0.13, 4.2], [-17.2, 9, -0.1, 1.2], [-3, 13, 0.1, 3.4], [-0.75, 7.6, 0.15, -1]];
  const geometry = fishGeometry();
  const school = new Float32Array(count * 4);
  const offset = new Float32Array(count * 4);
  const skin = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const group = Math.min(i % (schools.length + 2), schools.length - 1);
    const [y, radius, speed, phase] = schools[group]! as [number, number, number, number];
    // El último grupo es el mayor y no va en cardumen: rodea la torre y se ve por las ventanas de la portada.
    const loose = phase < 0;
    school.set([y, radius, speed, loose ? random() * Math.PI * 2 : phase], i * 4);
    const spread = Math.cbrt(random()) * 2.3;
    const a = random() * Math.PI * 2, b = Math.acos(2 * random() - 1);
    offset.set([Math.sin(b) * Math.cos(a) * spread, Math.cos(b) * spread * (loose ? 0.3 : 0.6), Math.sin(b) * Math.sin(a) * spread, random()], i * 4);
    const kind = group === 1 ? BARRACUDAS : JACKS;
    skin.set(loose && random() < 0.3 ? SURGEON : kind[Math.floor(random() * kind.length)]!, i * 3);
  }
  geometry.setAttribute("aSchool", new InstancedBufferAttribute(school, 4));
  geometry.setAttribute("aOffset", new InstancedBufferAttribute(offset, 4));
  geometry.setAttribute("aSkin", new InstancedBufferAttribute(skin, 3));

  const material = new ShaderMaterial({
    uniforms: { ...shared, uSkins: { value: skins } },
    ...CUTOUT,
    vertexShader: /* glsl */ `
      attribute vec4 aSchool, aOffset;
      attribute vec3 aSkin;
      uniform float uTime, uDepth, uAspect;
      uniform vec3 uRay;
      varying vec3 vWorld; varying vec2 vSkin; varying float vFlash, vLit, vShade;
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
        /* El grosor: máximo tras la cabeza, cero en la cola y en las aletas. */
        float along = clamp((.5 - p.x) / .7, 0., 1.), across = clamp(p.y / aSkin.z, -1., 1.);
        p.z *= aSkin.z * .42 * pow(max(sin(3.1416 * pow(along, .62)), 0.), .7) * sqrt(max(1. - across * across, 0.));
        /* Nado: una onda recorre el cuerpo y crece hacia la cola. */
        float tail = smoothstep(.4, -.5, p.x), beat = uTime * (8.5 - aSkin.y * 1.8) + aOffset.w * 40.;
        p.z += sin(p.x * 5.5 + beat) * .085 * tail * tail - sin(beat + 1.) * .012;
        float size = aSkin.y * (.78 + aOffset.w * .4);
        vWorld = here + (f * p.x + u * p.y + s * p.z) * size;
        vec2 cell = vec2(mod(aSkin.x, 2.), floor(aSkin.x * .5));
        vSkin = (cell * vec2(2., 1.) + vec2((.5 - position.x) * 2., .5 - position.y * 2.)) * .25;
        /* Lomo a la luz, vientre en sombra, y el destello de un costado al girar. */
        vLit = .86 + across * .16;
        vFlash = smoothstep(.93, 1., sin(uTime * .8 + aOffset.w * 50. + aOffset.x * 2.));
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
        /* Del lado del texto de cada habitación, los peces pasan en penumbra. */
        vShade = smoothstep(.25, -.45, gl_Position.x / gl_Position.w) * smoothstep(6.8, 8., uDepth) * step(1., uAspect);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSkins;
      varying vec3 vWorld; varying vec2 vSkin; varying float vFlash, vLit, vShade;
      ${WATER}${TRIM}
      void main(){
        vec4 skin = texture2D(uSkins, vSkin);
        float cut = trim(skin.a);
        float depth = -vWorld.y;
        vec3 tint = water(max(depth * .6 - 1., 0.));
        vec3 color = skin.rgb * (tint * 1.05 + .36) * vLit;
        color += skin.rgb * vFlash * .55 * (1. - vShade);
        color = mix(color, water(depth + 5.), vShade * .72);
        gl_FragColor = vec4(fog(color, vWorld, .042), cut);
      }`,
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------------------------------------------------------------------- Manta */

/** Lámina de la mantarraya, en metros: la silueta la recorta la foto (static/img/manta.webp) y la cola es un hilo aparte. */
function mantaGeometry(): BufferGeometry {
  const columns = 48, rows = 20, half = 1.75, metre = half / 372; // 372 píxeles de la celda = media envergadura
  const position: number[] = [], cell: number[] = [], index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      const x = (c / columns - 0.5) * 768, y = (r / rows) * 512;
      const body = Math.exp(-((x / 95) ** 2)) * Math.max(0, Math.sin(((y - 60) / 420) * Math.PI)) * 0.13;
      position.push(x * metre, body, (300 - y) * metre);
      cell.push(x / 768, y / 512);
    }
  }
  const across = columns + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const p = r * across + c;
      index.push(p, p + 1, p + across + 1, p, p + across + 1, p + across);
    }
  }
  const tail = position.length / 3, joints = 8;
  for (let i = 0; i <= joints; i++) {
    const t = i / joints;
    for (const side of [-1, 1]) {
      position.push(side * 0.028 * (1 - t * 0.85), 0, (300 - 466) * metre - t * 2.1);
      cell.push(0, 0.6); // la piel oscura del centro
    }
    if (i < joints) index.push(tail + i * 2, tail + i * 2 + 1, tail + i * 2 + 3, tail + i * 2, tail + i * 2 + 3, tail + i * 2 + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("aCell", new BufferAttribute(new Float32Array(cell), 2));
  geometry.setIndex(index);
  return geometry;
}

export function createManta(shared: Shared, skin: Texture): Mesh {
  const material = new ShaderMaterial({
    uniforms: { ...shared, uSkin: { value: skin } },
    side: DoubleSide,
    ...CUTOUT,
    vertexShader: /* glsl */ `
      attribute vec2 aCell;
      uniform float uTime;
      varying vec3 vWorld; varying vec2 vCell; varying float vLift;
      void main(){
        vec3 p = position; float s = abs(p.x) / 1.75;
        float beat = uTime * 1.25;
        p.y += sin(beat - s * 1.5) * pow(s, 1.7) * .75 + sin(beat) * -.08;
        p.y += sin(beat * .8 + p.z) * .12 * smoothstep(-.8, -2.6, p.z);
        p.x *= 1. - pow(s, 2.) * .10 * (1. + sin(beat));
        vLift = cos(beat - s * 1.5) * s;
        vCell = aCell;
        float a = uTime * .085 + 1.1;
        vec3 center = vec3(cos(a) * 8.6, -25.4 + sin(uTime * .13) * 1.2, sin(a) * 8.6);
        vec3 f = vec3(-sin(a), .06 * cos(uTime * .13), cos(a));
        vec3 side = normalize(cross(vec3(0., 1., 0.), f)); vec3 up = cross(f, side);
        float roll = .38; vec3 r = side * cos(roll) + up * sin(roll); vec3 u = up * cos(roll) - side * sin(roll);
        vWorld = center + (r * p.x + u * p.y + f * p.z) * 1.7;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSkin;
      varying vec3 vWorld; varying vec2 vCell; varying float vLift;
      ${WATER}${TRIM}
      void main(){
        /* Mitad de arriba de la imagen, el lomo; mitad de abajo, el vientre. */
        bool above = gl_FrontFacing;
        vec2 at = vec2(.5 + (above ? -vCell.x : vCell.x), (clamp(vCell.y, .004, .996) + (above ? 0. : 1.)) * .5);
        vec4 skin = texture2D(uSkin, at);
        float cut = trim(skin.a);
        vec3 tint = water(8.);
        vec3 back = tint * (.24 + .10 * vLift) + vec3(.55, .74, .82) * skin.r * .7;
        vec3 belly = mix(tint * .2, vec3(.60, .79, .86), skin.r) * (.82 - .12 * vLift);
        gl_FragColor = vec4(fog(above ? back : belly, vWorld, .034 + uVeil * .085), cut);
      }`,
  });
  const mesh = new Mesh(mantaGeometry(), material);
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------------------------------------------------------------------- Medusas */

/** Medusas filmadas: cada una es una lámina que mira a la cámara, con una de las cuatro celdas del video. */
export function createJellies(shared: Shared, count: number, film: IUniform<Texture>, finale: number): InstancedMesh {
  const random = seeded(21);
  const place = new Float32Array(count * 4); // posición y alto en metros
  const tone = new Float32Array(count * 3); // fase, celda y espejo
  const tall = [2.5, 3.1, 2.3, 2.1];
  for (let i = 0; i < count; i++) {
    const cell = i % 4;
    const a = (i / count) * Math.PI * 2 + random() * 0.8;
    const r = 5 + random() * 5.5;
    place.set([Math.sin(a) * r, -27.5 - random() * 5.5, Math.cos(a) * r, tall[cell]! * (0.75 + random() * 0.6)], i * 4);
    tone.set([random() * 6.28, cell, random() < 0.5 ? -1 : 1], i * 3);
    // Las dos últimas esperan al fondo, a cada lado de la torre: en una pantalla angosta serían las únicas a la vista.
    const last = count - i;
    if (last > 2) continue;
    const near = last === 1 ? 5.6 : 3.4, turn = finale + (last === 1 ? -0.2 : 0.42);
    place.set([Math.sin(turn) * near, last === 1 ? -29.6 : -30.1, Math.cos(turn) * near, 2.1], i * 4);
  }
  const geometry = new PlaneGeometry(320 / 448, 1);
  geometry.setAttribute("aPlace", new InstancedBufferAttribute(place, 4));
  geometry.setAttribute("aTone", new InstancedBufferAttribute(tone, 3));
  const mesh = new InstancedMesh(geometry, new ShaderMaterial({
    uniforms: { ...shared, uJelly: film },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    /* La luz de la medusa se suma, y su cuerpo tapa un poco lo de atrás. */
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aPlace; attribute vec3 aTone;
      uniform float uTime;
      varying vec3 vWorld; varying vec2 vCell;
      void main(){
        float t = uTime + aTone.x * 20.;
        vec3 center = aPlace.xyz + vec3(sin(t * .11) * .9, sin(t * .17) * 1.1, cos(t * .09) * .9);
        float turn = sin(t * .13) * .22;
        vec2 p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * vec2(position.x * aTone.z, position.y) * aPlace.w;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vWorld = center + right * p.x + up * p.y;
        vCell = vec2((aTone.y + clamp(uv.x, .004, .996)) * .25, 1. - uv.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uJelly;
      varying vec3 vWorld; varying vec2 vCell;
      void main(){
        vec3 light = max(texture2D(uJelly, vCell).rgb - .025, 0.) * vec3(.92, 1.05, 1.08);
        float far = exp(-distance(cameraPosition, vWorld) * .05);
        gl_FragColor = vec4(light * far * 1.25, max(light.r, max(light.g, light.b)) * far * .6);
      }`,
  }), count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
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
