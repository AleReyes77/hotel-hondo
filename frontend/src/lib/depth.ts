/** Convierte la posición del scroll en metros bajo el mar. */

export interface Point {
  scroll: number;
  depth: number;
}

/** Interpola entre puntos ordenados; fuera de ellos se queda en el extremo. */
export function depthAt(points: readonly Point[], scroll: number): number {
  const first = points[0];
  if (!first) return 0;
  if (scroll <= first.scroll) return first.depth;
  for (let i = 1; i < points.length; i++) {
    const to = points[i]!;
    if (scroll > to.scroll) continue;
    const from = points[i - 1]!;
    const span = to.scroll - from.scroll;
    return span <= 0 ? to.depth : from.depth + ((to.depth - from.depth) * (scroll - from.scroll)) / span;
  }
  return points.at(-1)!.depth;
}

/**
 * Cada sección declara su profundidad en `data-depth`. Mientras llena la pantalla, la cámara se
 * queda quieta a esos metros; entre una sección y la siguiente, baja.
 */
export function measure(sections: readonly HTMLElement[], scroll: number, viewport: number): Point[] {
  const points: Point[] = [];
  for (const section of sections) {
    const box = section.getBoundingClientRect();
    const top = box.top + scroll;
    const depth = Number(section.dataset.depth);
    const end = Number(section.dataset.depthEnd ?? depth);
    const enter = top;
    const leave = top + box.height - viewport;
    if (leave > enter) points.push({ scroll: enter, depth }, { scroll: leave, depth: end });
    else points.push({ scroll: (enter + leave) / 2, depth: (depth + end) / 2 });
  }
  // Una sección baja puede solaparse con la siguiente: el orden manda.
  for (let i = 1; i < points.length; i++) {
    points[i]!.scroll = Math.max(points[i]!.scroll, points[i - 1]!.scroll);
  }
  return points;
}
