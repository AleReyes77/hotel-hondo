import type { Footages, World } from "./gl/world.ts";
import type { PodSpec } from "./gl/tower.ts";
import { depthAt, measure, type Point } from "./lib/depth.ts";
import { $, $$, calm, clamp, fine, wide } from "./lib/env.ts";
import { cssWater } from "./lib/water.ts";
import { createGauge } from "./ui/gauge.ts";
import { createLamp } from "./ui/lamp.ts";
import { goTo, gsap, ScrollTrigger } from "./ui/scroll.ts";
import { sinkText } from "./ui/type.ts";

const root = document.documentElement;

/** Pantalla de entrada: el nombre se llena de agua mientras carga de verdad lo necesario. */
function createLoader(): { step(to: number): void; done(): Promise<void> } {
  const loader = $("[data-loader]");
  const count = $("[data-loader-count]");
  const state = { value: 0 };
  const show = (): void => {
    if (count) count.textContent = String(Math.round(state.value));
    loader?.style.setProperty("--level", String(state.value / 100));
  };
  const step = (to: number): void => {
    gsap.to(state, { value: to, duration: calm ? 0 : 0.7, ease: "power2.out", overwrite: true, onUpdate: show });
  };
  return {
    step,
    async done() {
      await gsap.to(state, { value: 100, duration: calm ? 0 : 0.6, ease: "power2.inOut", overwrite: true, onUpdate: show });
      root.classList.add("is-ready");
      loader?.addEventListener("transitionend", () => loader.remove(), { once: true });
      setTimeout(() => loader?.remove(), 1500);
    },
  };
}

const podSpecs = (): PodSpec[] =>
  $$("[data-room]").map(({ dataset }) => ({
    slug: dataset.room!, depth: Number(dataset.depth), outside: dataset.bed!, inside: dataset.view!,
  }));

const footages = ({ dataset: d }: HTMLElement): Footages => ({
  sea: { still: d.seaStill!, webm: d.seaWebm!, mp4: d.seaMp4! },
  jellies: { still: d.jelliesStill!, webm: d.jelliesWebm!, mp4: d.jelliesMp4! },
  fish: d.fish!,
  manta: d.manta!,
});

export async function startHome(onDepth: (depth: number) => void): Promise<void> {
  const loader = createLoader();
  loader.step(25);
  const canvas = $<HTMLCanvasElement>("[data-sea]")!;
  const gauge = createGauge($("[data-gauge]"));
  const sections = $$("[data-depth]");

  /* Mundo 3D: se descarga aparte. Si falla, la página se queda con el fondo degradado y las fotos. */
  let world: World | null = null;
  try {
    const { createWorld } = await import("./gl/world.ts");
    loader.step(70);
    await document.fonts.ready;
    world = await createWorld(canvas, podSpecs(), footages(canvas));
    world.setHero(calm ? 0 : clamp(scrollY / innerHeight));
    await world.warm();
    world.frame(0.016);
  } catch (error) {
    console.warn("Sin WebGL: se muestra la versión en imágenes.", error);
    root.classList.add("no-gl");
  }

  /* Profundidad */
  let points: Point[] = [];
  const remeasure = (): void => {
    points = measure(sections, scrollY, innerHeight);
  };
  remeasure();
  ScrollTrigger.addEventListener("refresh", remeasure);

  const backdrop = $(".backdrop")!;
  let painted = -1;
  // Se lee al llegar el evento: hacerlo en cada cuadro, con estilos recién escritos, recalcula la página dos veces.
  let scrolled = scrollY;
  addEventListener("scroll", () => {
    scrolled = scrollY;
  }, { passive: true });
  gsap.ticker.add((_time, delta) => {
    const depth = depthAt(points, scrolled);
    if (Math.abs(depth - painted) > 0.01) {
      painted = depth;
      gauge(depth);
      onDepth(depth);
      // Solo si el degradado se ve, y solo en él: en la raíz obligaría a recalcular toda la página.
      if (!world) {
        backdrop.style.setProperty("--water", cssWater(depth));
        // Cerca de la superficie el degradado es corto: el texto oscuro debe leerse también abajo.
        backdrop.style.setProperty("--water-deep", cssWater(depth + clamp(2.5 + depth * 0.6, 2.5, 7)));
      }
    }
    world?.setDepth(depth);
    world?.frame(delta / 1000);
  });

  if (world) {
    const active = world;
    let width = innerWidth;
    addEventListener("resize", () => {
      // En el celular, la barra del navegador cambia solo el alto: no vale la pena recalcular.
      if (!fine && innerWidth === width) return;
      width = innerWidth;
      active.resize();
    });
    if (fine) addEventListener("pointermove", (e) => active.setPointer((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true });
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      active.setPaused(true);
      world = null;
      painted = -1;
      root.classList.add("no-gl");
      ScrollTrigger.refresh();
    });
  }

  heroScene(world);
  eyeScene(world);
  roomScenes(world);
  sinkText($("[data-sink]"));
  createLamp($("[data-lamp]"));

  $("[data-ascend]")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    goTo(0, 4.5);
  });

  await loader.done();
  ScrollTrigger.refresh();
}

function heroScene(world: World | null): void {
  const hero = $("[data-hero]")!;
  const copy = $("[data-hero-copy]")!;
  if (calm) {
    // Sin zoom: la portada se queda quieta y se aparta al pasar a la siguiente sección.
    ScrollTrigger.create({ trigger: hero, start: "top top", end: "bottom 60%", onLeave: () => world?.setHero(1), onEnterBack: () => world?.setHero(0) });
    return;
  }
  gsap.from(copy.children, { y: 40, opacity: 0, duration: 1.2, ease: "expo.out", stagger: 0.1, delay: 0.5 });
  ScrollTrigger.create({
    trigger: hero, start: "top top", end: "bottom bottom",
    onUpdate: ({ progress }) => world?.setHero(progress),
  });
  gsap.to(copy, { autoAlpha: 0, y: -90, ease: "none", scrollTrigger: { trigger: hero, start: "8% top", end: "34% top", scrub: true } });
}

function eyeScene(world: World | null): void {
  const section = $("[data-eye]")!;
  const glass = $("[data-eye-glass]", section)!;
  const video = $<HTMLVideoElement>("[data-eye-video]", section)!;
  const toggle = $<HTMLButtonElement>("[data-eye-toggle]", section)!;

  let wanted = !calm;
  const sync = (): void => {
    const playing = !video.paused;
    toggle.classList.toggle("is-playing", playing);
    toggle.setAttribute("aria-label", playing ? "Pausar video" : "Reproducir video");
  };
  video.addEventListener("play", sync);
  video.addEventListener("pause", sync);
  toggle.addEventListener("click", () => {
    wanted = video.paused;
    if (wanted) void video.play().catch(() => undefined);
    else video.pause();
  });
  let loaded = false;
  new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting || loaded) return;
    loaded = true;
    for (const source of $$<HTMLSourceElement>("source", video)) source.src = source.dataset.src!;
    video.load();
  }, { rootMargin: "100% 0px" }).observe(section);
  new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting && wanted) void video.play().catch(() => undefined);
    else video.pause();
  }).observe(section);

  if (calm) return;
  const copy = $("[data-eye-copy]", section)!;
  const state = { r: 0 };
  const from = (): number => Math.min(innerWidth * (wide.matches ? 0.13 : 0.3), innerHeight * 0.26);
  const to = (): number => Math.hypot(innerWidth, innerHeight) / 2 + 4;
  const apply = (): void => {
    const t = state.r;
    glass.style.clipPath = t >= 1 ? "none" : `circle(${(from() * (to() / from()) ** t).toFixed(1)}px at 50% 50%)`;
  };
  apply();
  gsap.timeline({
    scrollTrigger: {
      trigger: section, start: "top top", end: "bottom bottom", scrub: true, onRefresh: apply,
      onUpdate: ({ progress }) => {
        // Con el video a pantalla completa, el mar de atrás no se ve: se deja de dibujar.
        world?.setPaused(progress > 0.6 && progress < 0.995);
        section.dataset.inkNow = progress > 0.35 ? "light" : "dark";
        section.dispatchEvent(new CustomEvent("ink", { bubbles: true }));
      },
      onLeave: () => world?.setPaused(false),
      onLeaveBack: () => world?.setPaused(false),
    },
  })
    .to(state, { r: 1, duration: 0.55, ease: "power1.in", onUpdate: apply }, 0.05)
    .to($(".eye__side--a", section), { xPercent: -60, opacity: 0, duration: 0.3, ease: "power1.in" }, 0.05)
    .to($(".eye__side--b", section), { xPercent: 60, opacity: 0, duration: 0.3, ease: "power1.in" }, 0.05)
    .fromTo($("video", glass), { scale: 1.35 }, { scale: 1, duration: 0.6, ease: "none" }, 0.05)
    .fromTo([...copy.children], { y: 60, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.14, stagger: 0.04, ease: "power2.out" }, 0.62)
    .to({}, { duration: 0.14 });
}

function roomScenes(world: World | null): void {
  for (const room of $$("[data-room]")) {
    const flip = $<HTMLButtonElement>("[data-room-flip]", room)!;
    if (!world) flip.hidden = true;
    flip.addEventListener("click", () => {
      const inside = flip.getAttribute("aria-pressed") !== "true";
      flip.setAttribute("aria-pressed", String(inside));
      flip.textContent = inside ? "Mirar desde fuera" : "Mirar desde dentro";
      world?.flip(room.dataset.room!, inside);
    });
    if (calm || !world) continue;
    const parts = $$(".room__copy > *, .room__index", room);
    gsap.timeline({ scrollTrigger: { trigger: room, start: "top 62%", end: "top 4%", scrub: 0.3 } })
      .fromTo(parts, { y: 70, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.08, ease: "power2.out" });
    gsap.fromTo($(".room__stage", room), { opacity: 1 }, {
      opacity: 0, ease: "power1.in", immediateRender: false,
      scrollTrigger: { trigger: room, start: "bottom 92%", end: "bottom 45%", scrub: true },
    });
  }
}
