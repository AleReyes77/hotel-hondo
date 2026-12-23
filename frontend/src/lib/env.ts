/** Lo que el dispositivo permite y lo que la persona prefiere. */

export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
export const wide = matchMedia("(min-width: 801px)");

export const clamp = (value: number, min = 0, max = 1): number => Math.min(max, Math.max(min, value));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Suavizado que no depende de los FPS: igual de rápido a 30 que a 144 Hz. */
export const damp = (a: number, b: number, speed: number, dt: number): number =>
  lerp(a, b, 1 - Math.exp(-speed * dt));

export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(selector);
export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] => [
  ...root.querySelectorAll<T>(selector),
];
