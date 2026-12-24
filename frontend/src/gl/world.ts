import {
  DataTexture, LinearFilter, NoColorSpace, PerspectiveCamera, RGBAFormat, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import { calm, clamp, damp, lerp } from "../lib/env.ts";
import { waterTable } from "../lib/water.ts";
import { createBackdrop, type Shared } from "./backdrop.ts";
import { createFootage, loadPicture, type Reel } from "./footage.ts";
import { createHero } from "./hero.ts";
import { createDrift, createFish, createJellies, createManta, createSeabed } from "./life.ts";
import { createTower, EYE_OFFSET, POD_ORBIT, type PodSpec } from "./tower.ts";

/** Lo filmado que usa la escena; las direcciones las pone la plantilla. */
export interface Footages {
  sea: Reel;
  jellies: Reel;
  fish: string;
  manta: string;
}

export interface World {
  setDepth(depth: number): void;
  setHero(progress: number): void;
  setPointer(x: number, y: number): void;
  setPaused(paused: boolean): void;
  flip(slug: string, inside: boolean): void;
  /** Compila los shaders y sube las mallas antes de mostrar nada, para no tropezar al bajar. */
  warm(): Promise<void>;
  /** Avanza y dibuja un cuadro. `dt` en segundos. */
  frame(dt: number): void;
  resize(): void;
  readonly quality: number;
}

interface Shot {
  depth: number;
  angle: number;
  radius: number;
  /** Desplazamiento de lente: dónde queda la torre, en fracción de pantalla. */
  x: number;
  y: number;
  /** 0: la torre es protagonista. 1: se hunde en la niebla para dejar leer el texto. */
  veil?: number;
}

const FULL_TURN = Math.PI * 2;

/** El recorrido de la cámara. Las habitaciones calculan el suyo; el resto se decide aquí. */
function shots(pods: readonly { depth: number; angle: number }[], upright: boolean, tan: number, aspect: number): Shot[] {
  // Distancia a la que la ventana ocupa la fracción deseada de la pantalla.
  const eye = 1.42;
  const reach = upright ? eye / (tan * aspect * 0.8) : eye / (tan * Math.min(0.68, aspect * 0.42));
  const close = POD_ORBIT + EYE_OFFSET + reach;
  const side = upright ? 0 : 1;
  const rooms = pods.map((pod) => ({ depth: pod.depth, angle: pod.angle, radius: close, x: 0.23 * side, y: upright ? 0.2 : 0 }));
  const first = pods[0]?.angle ?? 0;
  const last = pods.at(-1)?.angle ?? 0;
  return [
    { depth: 0, angle: first - 1.5, radius: 14, x: 0, y: 0 },
    { depth: 3.5, angle: first - 1.15, radius: 17, x: 0.3 * side, y: 0, veil: 0.75 },
    { depth: 5, angle: first - 0.95, radius: 17, x: 0.1 * side, y: 0, veil: 1 },
    { depth: 6.6, angle: first - 0.7, radius: 15, x: 0.3 * side, y: 0, veil: 0.35 },
    ...rooms,
    { depth: 24, angle: last + 1, radius: 15, x: -0.22 * side, y: 0.06, veil: upright ? 1 : 0.7 },
    { depth: 26, angle: last + 1.5, radius: 17, x: 0.12 * side, y: 0, veil: 0.8 },
    { depth: 28, angle: last + 2.1, radius: 16, x: 0.06 * side, y: 0, veil: 0.85 },
    { depth: 30, angle: last + 2.7, radius: 15, x: 0, y: 0, veil: 0.5 },
    { depth: 32, angle: last + FULL_TURN * 0.55, radius: 13, x: 0, y: -0.04, veil: 0.2 },
  ].sort((a, b) => a.depth - b.depth);
}

export async function createWorld(canvas: HTMLCanvasElement, pods: readonly PodSpec[], footages: Footages): Promise<World> {
  const sea = createFootage(footages.sea);
  const swarm = createFootage(footages.jellies);
  const [skins, hide] = await Promise.all([loadPicture(footages.fish, true), loadPicture(footages.manta, true), sea.still, swarm.still]);
  const antialias = devicePixelRatio < 2;
  const renderer = new WebGLRenderer({
    canvas, antialias, alpha: false, stencil: false, powerPreference: "high-performance",
  });
  skins.anisotropy = hide.anisotropy = 4;
  const small = Math.min(innerWidth, innerHeight) < 600;
  const scene = new Scene();
  const camera = new PerspectiveCamera(36, 1, 0.3, 90);

  const table = new DataTexture(waterTable(), 256, 1, RGBAFormat);
  table.colorSpace = NoColorSpace;
  table.minFilter = table.magFilter = LinearFilter;
  table.needsUpdate = true;

  const shared: Shared = {
    uTime: { value: 0 }, uDepth: { value: 0 }, uAspect: { value: 1 }, uTan: { value: 0.3 }, uPixel: { value: 1 },
    uEdge: { value: antialias ? 0.15 : 0.5 }, uSink: { value: 0 }, uVeil: { value: 0 },
    uWater: { value: table }, uSea: sea.uniform, uPointer: { value: new Vector2() }, uRay: { value: new Vector3(0, 0, -1) },
  };

  const tower = createTower(shared, pods);
  const hero = createHero(shared);
  const fish = createFish(shared, small ? 192 : 384, skins);
  const manta = createManta(shared, hide);
  const jellies = createJellies(shared, small ? 8 : 12, swarm.uniform, shots(tower.pods, false, 0.3, 1.6).at(-1)!.angle);
  const seabed = createSeabed(shared);
  scene.add(createBackdrop(shared), tower.group, fish, manta, jellies, seabed, createDrift(shared, small ? 420 : 900), hero.mesh);

  let path: Shot[] = [];
  let width = 0;
  let height = 0;
  let paused = false;
  let goal = 0;
  let depth = 0;
  const pointer = new Vector2();
  const eased = new Vector2();
  const target = new Vector3();

  /* Resolución adaptable: se mide el ritmo real y se ajusta el número de píxeles, no la escena. */
  const best = Math.min(devicePixelRatio, small ? 1.75 : 1.5);
  let quality = Math.min(best, 1.25);
  let samples: number[] = [];
  let steady = 0;
  let patience = 4;
  let raised = false;
  /** Si con menos píxeles tampoco alcanza, las grabaciones se detienen en su último cuadro: mejor quietas que a tirones. */
  let film = true;

  function resize(): void {
    const box = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(box.width));
    height = Math.max(1, Math.round(box.height));
    const aspect = width / height;
    const upright = aspect < 0.85;
    camera.fov = upright ? 50 : 36;
    camera.aspect = aspect;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    shared.uAspect!.value = aspect;
    shared.uTan!.value = tan;
    path = shots(tower.pods, upright, tan, aspect);
    applyQuality();
    hero.resize(width, height);
  }

  function applyQuality(): void {
    renderer.setPixelRatio(quality);
    renderer.setSize(width, height, false);
    shared.uPixel!.value = (quality * height) / 900;
  }

  /** Baja pronto y sube con paciencia. Si una subida no aguanta, la siguiente espera el doble: así no oscila. */
  function tune(dt: number): void {
    if (dt > 0.2) return; // la pestaña estuvo oculta
    samples.push(dt);
    if (samples.length < 50) return;
    const middle = samples.sort((a, b) => a - b)[25]!;
    samples = [];
    if (middle > 1 / 48) {
      if (middle > 1 / 40 && quality < best * 0.6) film = false;
      if (raised) patience = Math.min(patience * 2, 64);
      raised = false;
      steady = 0;
      setQuality(quality * 0.84);
    } else if (middle < 1 / 58 && quality < best) {
      if (++steady < patience) return;
      raised = true;
      steady = 0;
      setQuality(quality * 1.12);
    } else {
      steady = 0;
    }
  }

  function setQuality(value: number): void {
    const next = clamp(value, 0.6, best);
    if (Math.abs(next - quality) < 0.02) return;
    quality = next;
    applyQuality();
  }

  function aim(): void {
    let i = 1;
    while (i < path.length - 1 && depth > path[i]!.depth) i++;
    const a = path[i - 1]!, b = path[i]!;
    const raw = clamp((depth - a.depth) / (b.depth - a.depth || 1));
    const t = raw * raw * (3 - 2 * raw);
    const angle = lerp(a.angle, b.angle, t) + eased.x * 0.05;
    const radius = lerp(a.radius, b.radius, t);
    const y = -Math.max(depth, 0.6);
    camera.position.set(Math.sin(angle) * radius, y + eased.y * 0.25, Math.cos(angle) * radius);
    camera.lookAt(0, y, 0);
    camera.setViewOffset(width, height, -lerp(a.x, b.x, t) * width, lerp(a.y, b.y, t) * height, width, height);
    shared.uVeil!.value = lerp(a.veil ?? 0, b.veil ?? 0, t);
    camera.updateMatrixWorld();
    target.set(eased.x, eased.y, 0.5).unproject(camera).sub(camera.position).normalize();
    (shared.uRay!.value as Vector3).copy(target);
  }

  resize();
  return {
    setDepth(value) {
      goal = value;
    },
    setHero(progress) {
      hero.progress(progress);
      // Por las ventanas de la portada se ve el fondo; al cruzarlas, el agua vuelve a la superficie.
      const crossed = clamp((progress - 0.42) / 0.5);
      shared.uSink!.value = lerp(12, 0, crossed * crossed * (3 - 2 * crossed));
    },
    setPointer(x, y) {
      pointer.set(x, y);
    },
    setPaused(value) {
      paused = value;
      if (!value) return;
      sea.play(false);
      swarm.play(false);
    },
    flip: tower.flip,
    resize,
    async warm() {
      await renderer.compileAsync(scene, camera);
      // La tarjeta gráfica termina de preparar cada malla la primera vez que la dibuja.
      const restore: (() => void)[] = [];
      scene.traverse((object) => {
        const { visible, frustumCulled } = object;
        restore.push(() => Object.assign(object, { visible, frustumCulled }));
        Object.assign(object, { visible: true, frustumCulled: false });
      });
      renderer.setViewport(0, 0, 16, 16);
      renderer.render(scene, camera);
      for (const undo of restore) undo();
      renderer.setViewport(0, 0, width, height);
    },
    frame(dt) {
      if (paused) return;
      // Cambiar el tamaño borra el lienzo: va antes de dibujar, nunca después, o se ve un cuadro en blanco.
      tune(dt);
      const step = Math.min(dt, 0.05);
      if (!calm) shared.uTime!.value += step;
      depth = damp(depth, goal, 7, step);
      eased.set(damp(eased.x, pointer.x, 4, step), damp(eased.y, pointer.y, 4, step));
      (shared.uPointer!.value as Vector2).copy(eased);
      shared.uDepth!.value = depth;
      // Lo que no se ve no se dibuja.
      fish.visible = depth < 26;
      manta.visible = depth > 18;
      jellies.visible = depth > 20;
      seabed.visible = depth > 19;
      // Cada video corre solo mientras se ve.
      sea.play(film && depth < 12);
      swarm.play(film && jellies.visible);
      tower.group.visible = (shared.uSink!.value as number) < 7;
      tower.update(step, depth);
      aim();
      renderer.render(scene, camera);
    },
    get quality() {
      return quality;
    },
  };
}
