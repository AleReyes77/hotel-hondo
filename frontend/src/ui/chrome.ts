import { $, $$, calm, fine } from "../lib/env.ts";
import { gsap, lock } from "./scroll.ts";

/** Menú a pantalla completa. Es un <dialog>: el foco y la tecla Escape ya vienen resueltos. */
export function setupMenu(): void {
  const dialog = $<HTMLDialogElement>("#menu");
  const opener = $("[data-menu-open]");
  const photo = $("[data-menu-photo]");
  if (!dialog || !opener) return;
  opener.addEventListener("click", () => {
    dialog.showModal();
    if (photo && !photo.childElementCount) preview($<HTMLAnchorElement>("[data-photo]", dialog)!);
    opener.setAttribute("aria-expanded", "true");
    lock(true);
    if (!calm) gsap.from($$(".menu__list a", dialog), { yPercent: 70, opacity: 0, duration: 0.7, ease: "expo.out", stagger: 0.045 });
  });
  dialog.addEventListener("close", () => {
    opener.setAttribute("aria-expanded", "false");
    lock(false);
  });
  dialog.addEventListener("click", (event) => {
    if ((event.target as Element).closest("[data-menu-close], a[href]")) dialog.close();
  });

  /* Vista previa de cada destino. */
  function preview(link: HTMLAnchorElement): void {
    if (!fine || !photo) return;
    const image = new Image();
    image.alt = "";
    image.src = `${photo.dataset.base}${link.dataset.photo}-800.webp`;
    image.decode().then(() => {
      photo.append(image);
      if (!calm) gsap.fromTo(image, { clipPath: "circle(0% at 50% 50%)", scale: 1.25 }, { clipPath: "circle(72% at 50% 50%)", scale: 1, duration: 0.8, ease: "expo.out" });
      while (photo.childElementCount > 2) photo.firstElementChild!.remove();
    }).catch(() => undefined);
  }
  for (const link of $$<HTMLAnchorElement>("[data-photo]", dialog)) {
    for (const event of ["pointerenter", "focus"]) link.addEventListener(event, () => preview(link));
  }
}

/** Cursor propio: un aro que crece sobre lo que se puede tocar. */
export function setupCursor(): void {
  const cursor = $(".cursor");
  if (!cursor || !fine || calm) return;
  document.documentElement.classList.add("has-cursor");
  const x = gsap.quickTo(cursor, "x", { duration: 0.28, ease: "power3" });
  const y = gsap.quickTo(cursor, "y", { duration: 0.28, ease: "power3" });
  addEventListener("pointermove", (event) => {
    x(event.clientX);
    y(event.clientY);
    const over = event.target as Element | null;
    cursor.classList.add("is-on");
    cursor.classList.toggle("is-over", Boolean(over?.closest?.("a, button, label, summary, .outing")));
    cursor.classList.toggle("is-hidden", Boolean(over?.closest?.("input:not([type=radio],[type=checkbox]), textarea, [data-lamp]")));
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => cursor.classList.remove("is-on"));
}

/** Botones que se acercan un poco al cursor. */
export function setupMagnets(): void {
  if (!fine || calm) return;
  for (const element of $$("[data-magnetic]")) {
    const x = gsap.quickTo(element, "x", { duration: 0.6, ease: "elastic.out(1, 0.5)" });
    const y = gsap.quickTo(element, "y", { duration: 0.6, ease: "elastic.out(1, 0.5)" });
    element.addEventListener("pointermove", (event) => {
      const box = element.getBoundingClientRect();
      x((event.clientX - box.left - box.width / 2) * 0.28);
      y((event.clientY - box.top - box.height / 2) * 0.38);
    });
    element.addEventListener("pointerleave", () => {
      x(0);
      y(0);
    });
  }
}

export function setupClock(): void {
  const clock = $("[data-clock]");
  if (!clock) return;
  const format = new Intl.DateTimeFormat("es-NI", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Managua" });
  const tick = (): void => {
    clock.textContent = `${format.format(new Date())}, hora de Nicaragua`;
  };
  tick();
  setInterval(tick, 15_000);
}

/** Confirmación antes de una acción que no se puede deshacer. */
export function setupConfirm(): void {
  for (const form of $$<HTMLFormElement>("form[data-confirm]")) {
    form.addEventListener("submit", (event) => {
      if (!confirm(form.dataset.confirm)) event.preventDefault();
    });
  }
}
