import { $, clamp } from "../lib/env.ts";
import { lightAt } from "../lib/water.ts";

const FLOOR = 32;

/** El profundímetro: el indicador de avance de la página, en metros. */
export function createGauge(root: HTMLElement | null): (depth: number) => void {
  if (!root) return () => undefined;
  const scale = $("[data-gauge-scale]", root)!;
  const depthText = $("[data-gauge-depth]", root)!;
  const lightText = $("[data-gauge-light]", root)!;
  for (let meter = 0; meter <= FLOOR; meter++) {
    const tick = document.createElement("li");
    if (meter % 10 === 0) tick.textContent = String(meter);
    scale.append(tick);
  }
  const labels = [...scale.children].filter((tick) => tick.textContent) as HTMLElement[];
  const mark = $("[data-gauge-mark]", root)!;
  let height = scale.clientHeight;
  new ResizeObserver(() => {
    height = scale.clientHeight;
  }).observe(scale);
  let shown = -1;
  return (depth) => {
    // Con `transform` el indicador se mueve sin recalcular la página.
    const at = `translateY(${(clamp(depth / FLOOR) * height).toFixed(1)}px)`;
    mark.style.transform = at;
    const whole = Math.round(depth);
    if (whole === shown) return;
    shown = whole;
    depthText.textContent = String(whole);
    lightText.textContent = String(lightAt(whole));
    // El número de la escala se aparta cuando la lectura le pasa por encima.
    for (const label of labels) {
      const gap = Number(label.textContent) - whole;
      label.classList.toggle("is-covered", gap > -3 && gap < 4);
    }
  };
}
