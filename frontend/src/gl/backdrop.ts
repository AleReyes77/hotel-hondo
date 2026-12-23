import { Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from "three";
import { CAUSTIC, NOISE, WATER } from "./chunks.ts";

export type Shared = Record<string, IUniform>;

/** El agua: degradado por profundidad, rayos de sol y la superficie vista desde abajo. */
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
      uniform float uTime, uDepth, uAspect, uTan;
      uniform vec2 uPointer;
      ${NOISE}${WATER}${CAUSTIC}
      void main(){
        vec2 p = vUv * 2. - 1.;
        float deep = uDepth + uSink;
        /* Junto a las habitaciones el agua es más honda del lado del texto: así se lee sin poner una caja. */
        deep += 8. * smoothstep(6.8, 8., uDepth) * smoothstep(.3, -.7, p.x) * step(1., uAspect);
        vec3 color = water(max(deep - p.y * 6.5, 0.));
        float shallow = exp(-deep * .085);

        /* Rayos: ruido en función del ángulo desde un sol que está fuera de cuadro. */
        vec2 v = vec2(p.x * uAspect - .35 - uPointer.x * .06, p.y - 1.75);
        float angle = atan(v.x, -v.y), reach = length(v);
        float rays = noise(vec2(angle * 11. + uTime * .05, uTime * .06)) * noise(vec2(angle * 29. - uTime * .08, 3.));
        color += vec3(.42, .78, .74) * rays * shallow * smoothstep(3.4, .4, reach) * .85;

        /* Superficie desde abajo: el rayo de vista corta el plano del mar. */
        if (p.y > .02 && deep < 11.) {
          float t = max(uDepth, .4) / (p.y * uTan);
          vec2 at = vec2(p.x * uAspect * uTan * t, t);
          float shine = net(at * .55, uTime * .5) * exp(-t * .055) * smoothstep(11., 3., uDepth);
          color += vec3(.7, .95, .9) * shine * .5 * smoothstep(.02, .7, p.y);
        }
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
