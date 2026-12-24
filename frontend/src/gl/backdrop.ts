import { Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from "three";
import { NOISE, SEA, WATER } from "./chunks.ts";

export type Shared = Record<string, IUniform>;

/** El agua: el color de cada profundidad con la luz de una grabación hecha bajo el mar. */
export function createBackdrop(shared: Shared): Mesh {
  const material = new ShaderMaterial({
    uniforms: shared,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime, uDepth, uAspect;
      uniform vec2 uPointer;
      ${NOISE}${WATER}${SEA}
      void main(){
        vec2 p = vUv * 2. - 1.;
        float deep = uDepth + uSink;
        /* Junto a las habitaciones el agua es más honda del lado del texto: así se lee sin poner una caja. */
        deep += 9.5 * smoothstep(6.8, 8., uDepth) * smoothstep(.3, -.7, p.x) * step(1., uAspect);
        vec3 color = water(max(deep - p.y * 6.5, 0.));
        /* El sol filmado se queda arriba al bajar: la toma se estira y se apaga con la profundidad. */
        float wide = max(uAspect, 1.15) * 1.12;
        float row = (1. - vUv.y) * 624. / 1.12 + 26. + min(deep * 9., 120.);
        vec3 filmed = sunlit((vUv.x - .5) * uAspect / wide + .5 - uPointer.x * .012, row);
        color = play(color, filmed, row, exp(-deep * .055));
        color *= 1. - .22 * dot(p * vec2(.6, .5), p * vec2(.6, .5)) * smoothstep(6., 20., uDepth);
        /* Grano fino: evita las franjas en los degradados oscuros. */
        color += (hash(gl_FragCoord.xy + fract(uTime) * 60.) - .5) * .014;
        gl_FragColor = vec4(color, 1.);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
