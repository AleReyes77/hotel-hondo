import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { calm, fine } from "../lib/env.ts";

gsap.registerPlugin(ScrollTrigger);

/** Lenis solo con ratón: en pantallas táctiles el scroll del sistema ya es mejor que cualquier copia. */
export const lenis = calm || !fine ? null : new Lenis({ lerp: 0.105, wheelMultiplier: 0.95 });

if (lenis) {
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
}
gsap.ticker.lagSmoothing(0);

export function goTo(target: HTMLElement | number, duration = 1.6): void {
  if (lenis) lenis.scrollTo(target, { duration, easing: (t) => 1 - (1 - t) ** 4, force: true });
  else if (typeof target === "number") scrollTo({ top: target, behavior: calm ? "auto" : "smooth" });
  else target.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
}

export const lock = (locked: boolean): void => {
  if (locked) lenis?.stop();
  else lenis?.start();
};

export { gsap, ScrollTrigger };
