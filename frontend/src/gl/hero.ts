import { CanvasTexture, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from "three";
import { clamp, lerp } from "../lib/env.ts";
import type { Shared } from "./backdrop.ts";
import { NOISE, SEA, WATER } from "./chunks.ts";

/** Trazos de Anybody Extra Expanded, con 100 unidades de altura. Las O son círculos: ventanas. */
const H = "M0 100H37V63.3H101.3V100H138.3V0H101.3V39.6H37V0H0Z";
const N = "M0 100H37V25.5H37.3L98 100H156.2V0H119.2V72.1H119.1L59.8 0H0Z";
const D =
  "M0 100H80.3Q107.3 100 123.9 88.1Q140.5 76.2 140.5 49.9Q140.5 23.7 124 11.8Q107.4 0 80.3 0H0ZM37 76.2V23.8H71.8Q87.6 23.8 95.5 29.7Q103.5 35.7 103.5 49.9Q103.5 64.1 95.5 70.2Q87.6 76.2 71.8 76.2Z";

interface Ring {
  x: number;
  y: number;
  outer: number;
  inner: number;
}
interface Layout {
  width: number;
  height: number;
  letters: readonly (readonly [path: string, x: number, y: number])[];
  rings: readonly [Ring, Ring];
}

const LANDSCAPE: Layout = {
  width: 778,
  height: 150,
  letters: [[H, 0, 25], [N, 308, 25], [D, 480, 25]],
  rings: [{ x: 223, y: 75, outer: 75, inner: 53 }, { x: 703, y: 75, outer: 75, inner: 53 }],
};
/** Aire alrededor de la palabra dentro de la textura, para que las letras del borde también queden suaves. */
const AIR = 4;
/** En vertical la palabra se parte y la última O crece hasta llenar el ancho. */
const PORTRAIT: Layout = {
  width: 464,
  height: 466,
  letters: [[H, 0, 25], [N, 308, 25], [D, 0, 264]],
  rings: [{ x: 223, y: 75, outer: 75, inner: 53 }, { x: 314, y: 314, outer: 150, inner: 112 }],
};

export interface Hero {
  mesh: Mesh;
  resize(width: number, height: number): void;
  /** 0: superficie. 0,45: el agua cubrió la palabra. 1: cruzamos la última O. */
  progress(value: number): void;
}

const ease = (t: number): number => t * t * (3 - 2 * t);

export function createHero(shared: Shared): Hero {
  const canvas = document.createElement("canvas");
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;

  const uniforms = {
    ...shared,
    uWord: { value: texture },
    uView: { value: new Vector2(1, 1) },
    uWordSize: { value: new Vector2(1, 1) },
    uOrigin: { value: new Vector2() },
    uScale: { value: 1 },
    uZoom: { value: 1 },
    uLine: { value: 0.5 },
    uRingA: { value: new Vector3() },
    uRingB: { value: new Vector3() },
    uInnerA: { value: 1 },
    uInnerB: { value: 1 },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uWord;
      uniform vec2 uView, uWordSize, uOrigin, uPointer;
      uniform float uTime, uScale, uZoom, uLine, uInnerA, uInnerB;
      uniform vec3 uRingA, uRingB;
      ${NOISE}${WATER}${SEA}

      const float CUT = 490.;                                /* fila de las olas que toca el lente */

      void main(){
        vec2 px = vec2(vUv.x, 1. - vUv.y) * uView;           /* píxeles, con y hacia abajo */
        float x = px.x / uView.y;
        float swell = sin(x * 5. + uTime * .9) * .011 + sin(x * 11.3 - uTime * 1.3) * .006
                    + sin(x * 23. + uTime * 2.1) * .0025 + (noise(vec2(x * 4., uTime * .5)) - .5) * .014;
        float line = uLine + swell;
        float under = line - vUv.y;                           /* > 0 dentro del agua */
        float wet = smoothstep(-.0012, .0012, under);

        float aspect = uView.x / uView.y;
        float lens = exp(-abs(under) * 90.);                  /* junto al borde, el agua hace de lupa */

        /* Arriba: cielo y olas filmados a ras de agua. */
        float wide = max(aspect, .54 * 1280. / CUT);
        float row = CUT - (vUv.y - uLine) * 1280. / wide;
        vec3 sky = waves((vUv.x - .5) * aspect / wide + .5, row + lens * 16.);

        /* Abajo: el sol filmado desde el fondo. */
        float down = max(under, 0.);
        wide = max(aspect, 1.9);
        row = (uLine - vUv.y) * 1280. / wide + 8.;
        vec3 filmed = sunlit((vUv.x - .5) * aspect / wide + .5 + lens * .006, row - lens * 14.);
        vec3 deep = mix(filmed, play(water(down * 11.), filmed, row, 1.), clamp(down * 1.15, 0., 1.));

        /* La palabra. Bajo el agua, la refracción la dobla. */
        vec2 bend = vec2(
          sin(px.y * .022 + uTime * 1.7) * 7. + sin(px.y * .051 - uTime * 2.3) * 3.5,
          sin(px.x * .017 + uTime * 1.3) * 5.
        ) * smoothstep(0., .05, under) * (.35 + smoothstep(0., .5, under) * 1.2) * uView.y / 900.
          * mix(1., .12, smoothstep(1., 2.2, uZoom));           /* de cerca, el aro se ve firme */
        vec2 pivot = uOrigin + uRingB.xy * uScale;
        vec2 at = (px + bend - pivot) / uZoom + pivot;
        vec2 w = (at - uOrigin) / uScale;                     /* unidades de la palabra */
        vec2 t = (w + ${AIR}.) / (uWordSize + ${AIR * 2}.);
        float ink = 0.;
        if (all(greaterThan(t, vec2(0.))) && all(lessThan(t, vec2(1.)))) ink = texture2D(uWord, t).a;
        float soft = .75 / (uScale * uZoom);
        float da = distance(w, uRingA.xy), db = distance(w, uRingB.xy);
        float ringA = smoothstep(soft, -soft, da - uRingA.z), ringB = smoothstep(soft, -soft, db - uRingB.z);
        float hole = max(smoothstep(soft, -soft, da - uInnerA), smoothstep(soft, -soft, db - uInnerB));
        ink = max(ink, max(ringA, ringB));

        vec3 dry = mix(vec3(.02, .19, .33), vec3(.03, .26, .42), clamp(w.y / uWordSize.y, 0., 1.));
        vec3 soaked = mix(vec3(.02, .16, .29), deep * vec3(.45, .9, 1.), .2 + clamp(under * .55, 0., .4));
        vec3 letter = mix(dry, soaked, wet);
        /* Bisel de los ojos de buey: luz arriba, sombra abajo. */
        float bevel = max(ringA * smoothstep(6., 0., abs(da - uInnerA - 3.)), ringB * smoothstep(6., 0., abs(db - uInnerB - 3.)));
        letter += bevel * vec3(.07, .13, .15) * (1. - wet * .45);

        vec3 color = mix(sky, deep, wet);
        color = mix(color, letter, ink);
        /* Menisco: el filo de agua pegado al lente, con su brillo irregular y su sombra. */
        float glint = noise(vec2(x * 9. - uTime * .35, uTime * .22));
        color *= 1. - smoothstep(.016, .0, under) * wet * .3;
        color = mix(color, vec3(.90, .99, 1.), smoothstep(.0012 + glint * .003, .0, abs(under - .0012)) * (.35 + glint * .6));
        color += (hash(gl_FragCoord.xy) - .5) * .012;
        gl_FragColor = vec4(color, 1. - hole);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;

  let view = { width: 1, height: 1 };
  let target = LANDSCAPE.rings[1];
  let scale = 1;

  return {
    mesh,
    resize(width, height) {
      view = { width, height };
      const layout = width / height < 0.85 ? PORTRAIT : LANDSCAPE;
      const upright = layout === PORTRAIT;
      const margin = upright ? 0.07 : 0.04;
      scale = Math.min((width * (1 - margin * 2)) / layout.width, (height * (upright ? 0.5 : 0.42)) / layout.height);
      const ratio = Math.min((2048 * 0.98) / (layout.width + AIR * 2), scale * 1.5);
      canvas.width = Math.round((layout.width + AIR * 2) * ratio);
      canvas.height = Math.round((layout.height + AIR * 2) * ratio);
      const pen = canvas.getContext("2d")!;
      pen.clearRect(0, 0, canvas.width, canvas.height);
      pen.fillStyle = "#fff";
      for (const [path, x, y] of layout.letters) {
        pen.setTransform(ratio, 0, 0, ratio, (x + AIR) * ratio, (y + AIR) * ratio);
        pen.fill(new Path2D(path), "evenodd");
      }
      pen.setTransform(1, 0, 0, 1, 0, 0);
      texture.dispose();
      texture.needsUpdate = true;

      const [a, b] = layout.rings;
      target = b;
      uniforms.uView.value.set(width, height);
      uniforms.uWordSize.value.set(layout.width, layout.height);
      uniforms.uScale.value = scale;
      uniforms.uOrigin.value.set(
        (width - layout.width * scale) / 2,
        upright ? height * 0.12 : height * 0.47 - (layout.height * scale) / 2,
      );
      uniforms.uRingA.value.set(a.x, a.y, a.outer);
      uniforms.uRingB.value.set(b.x, b.y, b.outer);
      uniforms.uInnerA.value = a.inner;
      uniforms.uInnerB.value = b.inner;
    },
    progress(value) {
      const p = clamp(value);
      mesh.visible = p < 0.995;
      uniforms.uLine.value = lerp(0.5, 1.12, ease(clamp(p / 0.5)));
      // El zoom termina justo cuando la abertura cubre la esquina más lejana.
      const center = uniforms.uOrigin.value;
      const cx = center.x + target.x * scale;
      const cy = center.y + target.y * scale;
      const corner = Math.hypot(Math.max(cx, view.width - cx), Math.max(cy, view.height - cy));
      const full = (corner * 1.12) / (target.inner * scale);
      uniforms.uZoom.value = Math.exp(Math.log(full) * ease(clamp((p - 0.4) / 0.6)));
    },
  };
}
