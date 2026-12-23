import {
  AdditiveBlending, CircleGeometry, CylinderGeometry, DoubleSide, Euler, Group,
  InstancedMesh, LatheGeometry, LinearFilter, Matrix4, Mesh, NoColorSpace, PlaneGeometry, Quaternion,
  ShaderMaterial, SphereGeometry, Texture, TorusGeometry, Vector2, Vector3,
} from "three";
import { damp } from "../lib/env.ts";
import type { Shared } from "./backdrop.ts";
import { CAUSTIC, NOISE, WATER } from "./chunks.ts";

export interface PodSpec {
  slug: string;
  depth: number;
  outside: string;
  inside: string;
}
export interface Pod extends PodSpec {
  /** Ángulo alrededor de la torre hacia el que mira la ventana. */
  angle: number;
}
export interface Tower {
  group: Group;
  pods: Pod[];
  update(dt: number, depth: number): void;
  flip(slug: string, inside: boolean): void;
}

export const POD_ORBIT = 3.5;
const POD_RADIUS = 2.1;
const EYE_RADIUS = 1.42;
export const EYE_OFFSET = Math.sqrt(POD_RADIUS ** 2 - EYE_RADIUS ** 2);
const ANGLES = [-0.35, 0.95, 2.25, 3.6];

const HULL_VERTEX = /* glsl */ `
  varying vec3 vWorld, vNormalW, vLocal;
  void main(){
    vec4 local = vec4(position, 1.);
    vec3 n = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix * local; n = mat3(instanceMatrix) * n;
    #endif
    vec4 world = modelMatrix * local;
    vWorld = world.xyz; vNormalW = normalize(mat3(modelMatrix) * n); vLocal = position;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

/** Casco de cerámica clara: luz desde arriba, cáusticas cerca de la superficie y juntas finas. */
function hullMaterial(shared: Shared, detail: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: shared,
    side: DoubleSide,
    vertexShader: HULL_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vNormalW, vLocal;
      uniform float uTime;
      ${NOISE}${WATER}${CAUSTIC}
      void main(){
        vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1. : -1.);
        vec3 eye = normalize(cameraPosition - vWorld);
        float depth = max(-vWorld.y, 0.);
        /* Cerámica clara: refleja el color del agua, pero no se tiñe del todo. */
        vec3 tint = water(depth * .55 + uSink * .5);
        tint = mix(tint, vec3(dot(tint, vec3(.26, .54, .2))) * vec3(1.12, 1.16, 1.12), .46);
        float top = n.y * .5 + .5;
        vec3 color = tint * (.34 + top * .95) + vec3(.03, .05, .06);
        color += tint * net(vWorld.xz * .9 + vWorld.y * .4, uTime * .7) * top * .9 * exp(-depth * .09);
        float rim = pow(1. - max(dot(n, eye), 0.), 3.);
        color += water(max(depth - 5., 0.)) * rim * .55;
        vec3 glow = vec3(0.);
        ${detail}
        /* El velo aparta la torre cuando hay texto delante. */
        color = fog(color, vWorld, .034 + uVeil * .075 + uSink * .03) + glow * (1. - uVeil * .88);
        gl_FragColor = vec4(color, 1.);
      }`,
  });
}

function load(url: string, onReady: (texture: Texture) => void): void {
  fetch(url)
    .then((response) => response.blob())
    .then((blob) => createImageBitmap(blob, { imageOrientation: "flipY" }))
    .then((bitmap) => {
      const texture = new Texture(bitmap);
      texture.flipY = false;
      texture.colorSpace = NoColorSpace;
      texture.minFilter = LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      onReady(texture);
    })
    .catch(() => undefined); // sin foto queda la luz cálida de la ventana
}

function eyeMaterial(shared: Shared): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      ...shared,
      uOutside: { value: null }, uInside: { value: null },
      uSizeA: { value: new Vector2(1, 1) }, uSizeB: { value: new Vector2(1, 1) },
      uFlip: { value: 0 }, uReady: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWorld, vEye;
      void main(){
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.);
        vWorld = world.xyz;
        /* Dirección de la mirada en el espacio de la ventana, para el paralaje interior. */
        vEye = transpose(mat3(modelMatrix)) * (cameraPosition - world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWorld, vEye;
      uniform sampler2D uOutside, uInside;
      uniform vec2 uSizeA, uSizeB;
      uniform float uTime, uFlip, uReady;
      ${NOISE}${WATER}${CAUSTIC}
      vec2 cover(vec2 uv, vec2 size){
        float ratio = size.x / size.y;
        vec2 fit = ratio > 1. ? vec2(1. / ratio, 1.) : vec2(1., ratio);
        return (uv - .5) * fit * .88 + .5;
      }
      void main(){
        vec2 c = vUv * 2. - 1.; float r = length(c);
        vec3 eye = normalize(vEye);
        vec2 look = -eye.xy / max(eye.z, .35) * .10;
        /* El cambio entre las dos fotos es una onda que sale del centro. */
        float front = uFlip * 1.5 - r;
        float mixer = smoothstep(-.12, .12, front);
        vec2 ripple = normalize(c + 1e-4) * sin(front * 26.) * .035 * smoothstep(.22, 0., abs(front)) * step(.001, uFlip) * step(uFlip, .999);
        vec2 uv = vUv + look + ripple - c * r * r * .035;
        vec3 a = texture2D(uOutside, cover(uv, uSizeA)).rgb;
        vec3 b = texture2D(uInside, cover(uv, uSizeB)).rgb;
        vec3 warm = mix(vec3(1., .72, .38), vec3(.55, .28, .12), smoothstep(0., 1., r));
        vec3 color = mix(warm * .8, mix(a, b, mixer), uReady);
        color *= 1. - smoothstep(.72, 1.02, r) * .75;                 /* sombra del marco */
        color += vec3(.5, .8, .85) * net(c * 2.2 + 4., uTime * .5) * .05;
        color += vec3(.75, .95, 1.) * smoothstep(.10, .0, abs(r - .86)) * smoothstep(.2, .9, dot(c, normalize(vec2(-.6, .8)))) * .28;
        gl_FragColor = vec4(fog(color, vWorld, .016), 1.);
      }`,
  });
}

/** Halo aditivo: da la sensación de resplandor sin pagar un posprocesado. */
function haloMaterial(shared: Shared): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vDepth;
      void main(){
        vUv = uv * 2. - 1.;
        vec4 center = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
        float size = length(vec3(instanceMatrix[0]));
        vDepth = -center.y;
        vec4 mv = viewMatrix * center; mv.xy += position.xy * size;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vDepth;
      uniform float uVeil;
      void main(){
        float glow = pow(max(1. - length(vUv), 0.), 2.4);
        gl_FragColor = vec4(vec3(1., .74, .42) * glow * (.10 + .34 * smoothstep(8., 24., vDepth)) * (1. - uVeil * .8), 1.);
      }`,
  });
}

export function createTower(shared: Shared, specs: readonly PodSpec[]): Tower {
  const group = new Group();
  const pods: Pod[] = specs.map((spec, i) => ({ ...spec, angle: ANGLES[i % ANGLES.length]! }));

  /* Eje: ascensor y escalera, con ojos de buey pequeños que suben en espiral. */
  const shaft = new Mesh(
    new CylinderGeometry(0.72, 0.72, 35, 40, 1, true),
    hullMaterial(shared, /* glsl */ `
      float turn = atan(vLocal.z, vLocal.x) / 6.28318 + .5;
      vec2 cell = vec2(turn * 5., vLocal.y * .8 + floor(turn * 5.) * .4);
      vec2 f = fract(cell) - .5; f.x *= .9;
      float port = smoothstep(.088, .066, length(f));
      glow = vec3(1., .74, .42) * port * (.22 + .58 * smoothstep(3., 16., depth));
      color *= 1. - smoothstep(.135, .105, length(f)) * .5;
      color *= 1. - smoothstep(.03, .0, abs(fract(vLocal.y * .25) - .5) * 4.) * .35;`),
  );
  shaft.position.y = -16.5;
  group.add(shaft);

  /* Cápsulas principales: esfera abierta por delante, con su marco. */
  const cut = Math.asin(EYE_RADIUS / POD_RADIUS);
  const shell = new SphereGeometry(POD_RADIUS, 48, 28, 0, Math.PI * 2, cut, Math.PI - cut).rotateX(Math.PI / 2);
  const hull = hullMaterial(shared, /* glsl */ `
    color *= 1. - smoothstep(.028, .0, abs(vLocal.z + .35)) * .45;
    color *= 1. - smoothstep(.02, .0, abs(abs(vLocal.x) - 1.2)) * .22 * step(vLocal.z, -.35);
    color += vec3(1., .7, .4) * smoothstep(1.1, 1.75, vLocal.z) * .16;`);
  const frame = hullMaterial(shared, /* glsl */ `color = color * .72 + rim * tint * .5;`);
  const plain = hullMaterial(shared, "");

  const place = (angle: number, depth: number, radius: number): Matrix4 =>
    new Matrix4().compose(
      new Vector3(Math.sin(angle) * radius, -depth, Math.cos(angle) * radius),
      new Quaternion().setFromEuler(new Euler(0, angle, 0)),
      new Vector3(1, 1, 1),
    );

  const minis: Matrix4[] = [];
  for (let i = 0; i < 12; i++) {
    const depth = 6 + i * 1.32;
    const angle = i * 2.4 + 1.9;
    if (pods.some((pod) => Math.abs(pod.depth - depth) < 1.9 && Math.cos(pod.angle - angle) > -0.2)) continue;
    minis.push(place(angle, depth, 2.15).scale(new Vector3(0.52, 0.52, 0.52)));
  }
  const bodies = [...pods.map((pod) => place(pod.angle, pod.depth, POD_ORBIT)), ...minis];
  const instanced = (geometry: ConstructorParameters<typeof InstancedMesh>[0], material: ShaderMaterial, matrices: Matrix4[]) => {
    const mesh = new InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };
  const move = (z: number) => new Matrix4().makeTranslation(0, 0, z);

  instanced(shell, hull, bodies);
  instanced(new TorusGeometry(EYE_RADIUS + 0.02, 0.13, 14, 72), frame, bodies.map((m) => m.clone().multiply(move(EYE_OFFSET))));
  instanced(new CylinderGeometry(0.42, 0.42, 2.4, 20, 1, true).rotateX(Math.PI / 2), plain, bodies.map((m) => m.clone().multiply(move(-2.4))));
  const bolts: Matrix4[] = [];
  for (const body of bodies.slice(0, pods.length)) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      bolts.push(body.clone().multiply(new Matrix4().makeTranslation(Math.cos(a) * 1.44, Math.sin(a) * 1.44, EYE_OFFSET + 0.13)));
    }
  }
  instanced(new SphereGeometry(0.035, 8, 6), plain, bolts);

  /* Ventanas pequeñas: solo luz. */
  const lit = new ShaderMaterial({
    uniforms: shared,
    vertexShader: HULL_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vNormalW, vLocal;
      ${WATER}
      void main(){
        float r = length(vLocal.xy) / 1.42;
        vec3 color = mix(vec3(1., .84, .58), vec3(.8, .42, .18), smoothstep(.1, 1., r + vLocal.y * .2));
        gl_FragColor = vec4(fog(color, vWorld, .02 + uVeil * .12), 1.);
      }`,
  });
  if (minis.length) instanced(new CircleGeometry(EYE_RADIUS, 32), lit, minis.map((m) => m.clone().multiply(move(EYE_OFFSET))));

  /* Ventanas principales: cada una con sus dos fotos. */
  const eyes = new Map<string, { material: ShaderMaterial; goal: number; depth: number; asked: boolean; spec: Pod }>();
  const glass = new CircleGeometry(EYE_RADIUS, 64);
  for (const pod of pods) {
    const material = eyeMaterial(shared);
    const mesh = new Mesh(glass, material);
    mesh.applyMatrix4(place(pod.angle, pod.depth, POD_ORBIT).multiply(move(EYE_OFFSET)));
    group.add(mesh);
    eyes.set(pod.slug, { material, goal: 0, depth: pod.depth, asked: false, spec: pod });
  }

  /* La Mesa: un disco con una franja de ventanas. */
  const profile = [
    [0, 1.15], [1.4, 1.1], [3.1, 0.72], [4.3, 0.28], [4.55, 0], [4.3, -0.32], [3.2, -0.72], [1.4, -1], [0, -1.05],
  ].map(([x, y]) => new Vector2(x, y));
  const table = new Mesh(
    new LatheGeometry(profile, 96),
    hullMaterial(shared, /* glsl */ `
      float around = atan(vLocal.z, vLocal.x) / 6.28318 * 26.;
      float band = smoothstep(.36, .30, abs(vLocal.y - .02));
      float post = smoothstep(.06, .10, abs(fract(around) - .5) * -1. + .5);
      glow = mix(vec3(1., .80, .52), vec3(1., .55, .25), smoothstep(-.3, .3, vLocal.y)) * band * post * (.75 + .25 * noise(vec2(around * 1.7, 1.)));`),
  );
  table.position.y = -24;
  group.add(table);

  /* Muelle en la superficie y pie sobre la arena. */
  const deck = new Mesh(new CylinderGeometry(3.4, 3.1, 0.35, 48), plain);
  deck.position.y = 0.4;
  const foot = new Mesh(
    new LatheGeometry([[0.7, 3], [0.85, 1.6], [1.5, 0.5], [3.4, 0], [3.8, -0.6]].map(([x, y]) => new Vector2(x, y)), 48),
    plain,
  );
  foot.position.y = -33.2;
  group.add(deck, foot);

  /* Halos */
  const halos = [
    ...bodies.map((m, i) => m.clone().multiply(move(EYE_OFFSET + 0.4)).scale(new Vector3().setScalar(i < pods.length ? 5.6 : 6.4))),
    new Matrix4().makeTranslation(0, -24, 0).scale(new Vector3().setScalar(12)),
  ];
  instanced(new PlaneGeometry(1, 1), haloMaterial(shared), halos).renderOrder = 5;

  return {
    group,
    pods,
    update(dt, depth) {
      for (const eye of eyes.values()) {
        const u = eye.material.uniforms;
        u.uFlip!.value = damp(u.uFlip!.value as number, eye.goal, 2.6, dt);
        if (u.uOutside!.value) u.uReady!.value = damp(u.uReady!.value as number, 1, 2.5, dt);
        if (eye.asked || Math.abs(depth - eye.depth) > 9) continue;
        eye.asked = true;
        const set = (map: string, size: string) => (texture: Texture) => {
          u[map]!.value = texture;
          const image = texture.image as ImageBitmap;
          (u[size]!.value as Vector2).set(image.width, image.height);
        };
        load(eye.spec.inside, set("uInside", "uSizeB"));
        load(eye.spec.outside, set("uOutside", "uSizeA"));
      }
    },
    flip(slug, inside) {
      const eye = eyes.get(slug);
      if (eye) eye.goal = inside ? 1 : 0;
    },
  };
}

