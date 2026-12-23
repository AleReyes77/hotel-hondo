/** El color del agua según la profundidad. Es la única fuente de color de todo el sitio. */

type Rgb = readonly [number, number, number];

const STOPS: readonly (readonly [depth: number, color: Rgb])[] = [
  [0, [111, 214, 205]],
  [3, [62, 189, 196]],
  [5.5, [34, 160, 181]],
  [8, [14, 112, 150]],
  [12, [9, 83, 122]],
  [16, [7, 62, 99]],
  [20, [5, 46, 79]],
  [24, [4, 33, 61]],
  [30, [3, 18, 40]],
  [40, [2, 9, 22]],
];

export const MAX_DEPTH = 40;

export function waterAt(depth: number): Rgb {
  const d = Math.min(MAX_DEPTH, Math.max(0, depth));
  for (let i = 1; i < STOPS.length; i++) {
    const [to, end] = STOPS[i]!;
    if (d > to) continue;
    const [from, start] = STOPS[i - 1]!;
    const t = (d - from) / (to - from);
    return [0, 1, 2].map((c) => Math.round(start[c]! + (end[c]! - start[c]!) * t)) as unknown as Rgb;
  }
  return STOPS.at(-1)![1];
}

export const cssWater = (depth: number): string => `rgb(${waterAt(depth).join(" ")})`;

/** Tabla de color para la tarjeta gráfica: una fila de píxeles, de 0 a 40 metros. */
export function waterTable(size = 256): Uint8Array {
  const data = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) data.set([...waterAt((i / (size - 1)) * MAX_DEPTH), 255], i * 4);
  return data;
}

/** Porcentaje de luz solar que llega. En agua clara cae cerca de un 7 % por metro. */
export const lightAt = (depth: number): number => Math.round(100 * Math.exp(-0.07 * Math.max(0, depth)));
