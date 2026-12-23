import { SplitText } from "gsap/SplitText";
import { calm, clamp, fine, lerp } from "../lib/env.ts";
import { gsap } from "./scroll.ts";

gsap.registerPlugin(SplitText);

/** La presión sube una atmósfera cada diez metros, y las letras lo notan. */
export const stretchAt = (depth: number): number => Math.round(lerp(142, 54, clamp((depth - 3) / 29) ** 0.85));

/**
 * Títulos que se comprimen: llegan anchos y la presión de su profundidad los aprieta.
 * Cambiar el ancho de una letra recalcula su línea en cada cuadro, y un teléfono modesto lo nota:
 * en pantallas táctiles el apretón es una transformación, que resuelve la tarjeta gráfica.
 */
export function pressHeadings(headings: HTMLElement[]): void {
  for (const heading of headings) {
    const depth = Number(heading.closest<HTMLElement>("[data-depth]")?.dataset.depth ?? 12);
    const final = stretchAt(depth);
    heading.style.setProperty("--stretch", `${final}%`);
    heading.style.setProperty("--narrow", String(clamp((142 - final) / 88)));
    if (calm) continue;

    const split = SplitText.create(heading, { type: "lines", linesClass: "press__line", aria: "auto" });
    const wide = Math.min(150, final + 62);
    const state = { stretch: wide };
    const apply = (): void => heading.style.setProperty("--stretch", `${state.stretch.toFixed(1)}%`);
    gsap.set(heading, { autoAlpha: 0 });
    const arrival = gsap.timeline({ scrollTrigger: { trigger: heading, start: "top 84%", once: true } })
      .set(heading, { autoAlpha: 1 })
      .from(split.lines, { yPercent: 60, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.09 }, 0);
    if (!fine) {
      arrival.from(split.lines, {
        scaleX: 1 + (wide - final) / 150, transformOrigin: "0 50%", duration: 1.5, ease: "expo.out",
        onComplete: () => split.revert(),
      }, 0.08);
      continue;
    }
    arrival
      .call(apply, undefined, 0)
      .to(state, {
        stretch: final, duration: 1.5, ease: "expo.out", onUpdate: apply,
        onComplete: () => split.revert(), // al terminar, el título vuelve a ser texto normal y fluido
      }, 0.08);
  }
}

/** El párrafo de entrada se enciende palabra por palabra con el scroll. */
export function sinkText(paragraph: HTMLElement | null): void {
  if (!paragraph || calm) return;
  const split = SplitText.create(paragraph, { type: "words", aria: "auto" });
  gsap.fromTo(split.words, { opacity: 0.16, y: fine ? -10 : 0 }, {
    opacity: 1, y: 0, stagger: 0.5, ease: "none",
    scrollTrigger: { trigger: paragraph, start: "top 78%", end: "bottom 52%", scrub: 0.4 },
  });
}
