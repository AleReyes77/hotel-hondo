import { $, calm, damp } from "../lib/env.ts";

const VERTEX = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

/**
 * Absorción real: cada canal pierde luz a su ritmo (el rojo, diez veces más rápido que el azul).
 * La linterna devuelve la luz que falta, y por eso devuelve el color.
 */
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D photo; uniform vec2 view, size, lamp; uniform float depth, power, time;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  float a = view.x / view.y, b = size.x / size.y;
  vec2 fit = a > b ? vec2(1., b / a) : vec2(a / b, 1.);
  vec2 wave = vec2(sin(uv.y * 16. + time * .9), cos(uv.x * 13. + time * .7)) * .0014;
  vec3 real = texture(photo, (uv - .5) * fit * .985 + .5 + wave).rgb;
  vec3 left = exp(-vec3(.245, .052, .024) * depth);
  float luma = dot(real, vec3(.3, .59, .11));
  vec3 sunk = mix(real, vec3(luma), .12 * smoothstep(0., 20., depth)) * left;
  sunk = sunk * vec3(1., .98, 1.02) + vec3(.0, .035, .07) * smoothstep(0., 16., depth);
  vec2 d = (uv - lamp) * vec2(a, 1.); float r = length(d);
  float beam = (smoothstep(.34, .05, r) * .85 + smoothstep(.52, .1, r) * .28) * power;
  vec3 lit = real * vec3(1.10, 1.02, .92) * (1.06 - r * .5);
  vec3 c = mix(sunk, lit, clamp(beam, 0., 1.));
  c += (hash(gl_FragCoord.xy + fract(time) * 50.) - .5) * .02;
  color = vec4(c, 1.);
}`;

export function createLamp(frame: HTMLElement | null): void {
  if (!frame) return;
  const slider = $<HTMLInputElement>("[data-lamp-depth]", frame)!;
  const read = $<HTMLOutputElement>("[data-lamp-read]", frame)!;
  const canvas = document.createElement("canvas");
  canvas.className = "lamp__canvas";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = { view: at("view"), size: at("size"), lamp: at("lamp"), depth: at("depth"), power: at("power"), time: at("time") };

  let ready = false;
  let running = false;
  let last = 0;
  let touched = false;
  const goal = { x: 0.62, y: 0.42, power: 0, depth: Number(slider.value) };
  const now = { ...goal, depth: 0 };

  let stale = true;
  const draw = (time: number): void => {
    if (!running) return;
    // Cambiar el tamaño borra el lienzo: se hace aquí, justo antes de dibujar.
    if (stale) resize();
    stale = false;
    const dt = Math.min((time - last) / 1000, 0.05);
    last = time;
    if (!touched && !calm) {
      // Mientras nadie la toma, la linterna pasea sola para que se entienda qué hace.
      goal.x = 0.52 + Math.cos(time * 0.00055) * 0.24;
      goal.y = 0.42 + Math.sin(time * 0.0009) * 0.16;
      goal.power = 1;
    }
    now.x = damp(now.x, goal.x, 9, dt);
    now.y = damp(now.y, goal.y, 9, dt);
    now.power = damp(now.power, goal.power, 5, dt);
    now.depth = damp(now.depth, goal.depth, 3.5, dt);
    gl.uniform2f(u.lamp, now.x, now.y);
    gl.uniform1f(u.power, now.power);
    gl.uniform1f(u.depth, now.depth);
    gl.uniform1f(u.time, calm ? 0 : time / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(draw);
  };
  const run = (visible: boolean): void => {
    if (visible === running || !ready) return;
    running = visible;
    last = performance.now();
    if (visible) requestAnimationFrame(draw);
  };

  const resize = (): void => {
    const scale = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.round(frame.clientWidth * scale);
    canvas.height = Math.round(frame.clientHeight * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.view, canvas.width, canvas.height);
  };
  new ResizeObserver(() => { stale = true; }).observe(frame);

  let near = false;
  let visible = false;
  new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting || near) return;
    near = true;
    // `createImageBitmap` descomprime la foto fuera del hilo principal: el scroll no se entera.
    fetch(frame.dataset.src!)
      .then((response) => response.blob())
      .then((blob) => createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none" }))
      .then((image) => {
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        for (const [key, value] of [
          [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ] as const) gl.texParameteri(gl.TEXTURE_2D, key, value);
        gl.uniform2f(u.size, image.width, image.height);
        image.close();
        ready = true;
        frame.prepend(canvas);
        frame.classList.add("is-live");
        run(visible);
      })
      .catch(() => undefined); // queda la foto normal
  }, { rootMargin: "120% 0px" }).observe(frame);
  new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    run(visible);
  }).observe(frame);

  const aim = (event: PointerEvent): void => {
    const box = canvas.getBoundingClientRect();
    touched = true;
    goal.x = (event.clientX - box.left) / box.width;
    goal.y = 1 - (event.clientY - box.top) / box.height;
    goal.power = 1;
  };
  frame.addEventListener("pointermove", aim);
  frame.addEventListener("pointerdown", aim);
  frame.addEventListener("pointerleave", () => {
    touched = false;
  });
  const sync = (): void => {
    goal.depth = Number(slider.value);
    read.textContent = `${slider.value} m`;
    slider.style.setProperty("--fill", String(goal.depth / Number(slider.max)));
  };
  slider.addEventListener("input", sync);
  sync();
}
