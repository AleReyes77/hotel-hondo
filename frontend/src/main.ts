import "@fontsource-variable/anybody/wdth.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "./styles/base.css";
import "./styles/chrome.css";
import "./styles/home.css";
import "./styles/pages.css";
import "./styles/booking.css";

import { $, $$, calm } from "./lib/env.ts";
import { setupBooking } from "./ui/booking.ts";
import { setupClock, setupConfirm, setupCursor, setupMagnets, setupMenu } from "./ui/chrome.ts";
import { goTo, gsap, ScrollTrigger } from "./ui/scroll.ts";
import { setupSound } from "./ui/sound.ts";
import { pressHeadings } from "./ui/type.ts";

const root = document.documentElement;
root.classList.add("js");

setupMenu();
setupCursor();
setupMagnets();
setupClock();
setupConfirm();
const hearDepth = setupSound();
for (const form of $$<HTMLFormElement>("[data-booking]")) setupBooking(form);

/* Tinta: oscura sobre el agua clara, clara sobre la profunda. La decide la sección que está al centro. */
const setInk = (section: HTMLElement): void => {
  root.dataset.ink = section.dataset.inkNow ?? section.dataset.ink!;
};
const inked = $$("[data-ink]").filter((section) => section !== root);
let current: HTMLElement | null = null;
const watcher = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    current = entry.target as HTMLElement;
    setInk(current);
  }
}, { rootMargin: "-50% 0px -50% 0px" });
for (const section of inked) watcher.observe(section);
document.addEventListener("ink", (event) => {
  if (event.target === current) setInk(current as HTMLElement);
});

/* Con el formulario en pantalla, el botón de reservar de la barra se retira. */
const desk = new IntersectionObserver(
  ([entry]) => root.classList.toggle("is-booking", Boolean(entry?.isIntersecting)),
  { rootMargin: "-12% 0px -40% 0px" },
);
for (const form of $$("[data-booking]")) desk.observe(form);

/* Fotos que se mueven a otra velocidad que la página. */
if (!calm) {
  for (const element of $$("[data-drift]")) {
    const amount = Number(element.dataset.drift);
    gsap.fromTo(element, { yPercent: amount }, {
      yPercent: -amount, ease: "none", scrollTrigger: { trigger: element, start: "top bottom", end: "bottom top", scrub: true },
    });
  }
}

/* La marca de la barra aparece cuando la palabra gigante de la portada ya quedó atrás. */
ScrollTrigger.create({
  start: 0,
  end: () => innerHeight * 1.2,
  onToggle: ({ isActive }) => root.classList.toggle("at-top", isActive),
});
root.classList.toggle("at-top", scrollY < innerHeight * 1.2);

/* Al bajar, la marca se aparta para no cruzarse con los títulos; al subir, vuelve. */
ScrollTrigger.create({
  start: 0,
  end: "max",
  onUpdate: ({ direction }) => root.classList.toggle("is-down", direction === 1),
});

/* Enlaces dentro de la misma página. */
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href*="#"]');
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || link.pathname !== location.pathname) return;
  const target = link.hash.length > 1 ? document.getElementById(link.hash.slice(1)) : null;
  if (!target) return;
  event.preventDefault();
  history.pushState(null, "", link.hash);
  goTo(target);
  target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
});

if (root.dataset.page === "home") {
  const { startHome } = await import("./home.ts");
  await startHome(hearDepth);
} else {
  hearDepth(Number($(".room__depth b")?.textContent ?? 12));
}

/* Los títulos se miden con su fuente definitiva. */
await document.fonts.ready;
pressHeadings($$("[data-press]"));
ScrollTrigger.refresh();
