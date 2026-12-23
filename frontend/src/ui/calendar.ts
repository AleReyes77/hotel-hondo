import { $, $$ } from "../lib/env.ts";
import { addDays, addMonths, lastCheckOut, leadingBlanks, monthOf, nightsBetween, sayDay, sayMonth, type Night } from "../lib/dates.ts";

export interface Range {
  checkIn: string;
  checkOut: string;
}
interface Options {
  root: HTMLElement;
  today: string;
  windowDays: number;
  maxNights: number;
  initial: Range;
  load(month: string): Promise<Night[]>;
  onChange(range: Range): void;
}

const WEEK = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

/** Calendario de rango con el precio de cada noche. Se maneja también con las flechas del teclado. */
export function createCalendar(options: Options): { refresh(): void } {
  const { root, today, maxNights } = options;
  const nights = new Map<string, Night>();
  const loaded = new Set<string>();
  const lastMonth = monthOf(addDays(today, options.windowDays));
  let range: Range = { ...options.initial };
  let first = monthOf(range.checkIn || today);
  let focus = range.checkIn || today;
  let version = 0;

  const head = create("div", "calendar__head");
  const prev = create("button", "icon-button", "");
  const next = create("button", "icon-button", "");
  for (const [button, label, path] of [[prev, "Mes anterior", "M15 5l-7 7 7 7"], [next, "Mes siguiente", "M9 5l7 7-7 7"]] as const) {
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  const status = create("p", "calendar__status");
  status.setAttribute("aria-live", "polite");
  head.append(prev, status, next);
  const grid = create("div", "calendar__months");
  root.replaceChildren(head, grid);
  root.hidden = false;

  const visibleMonths = (): string[] => (root.clientWidth > 620 ? [first, addMonths(first, 1)] : [first]);

  function selectable(day: string): boolean {
    if (day < today) return false;
    const night = nights.get(day);
    if (range.checkIn && !range.checkOut && day > range.checkIn) return day <= lastCheckOut(range.checkIn, nights, maxNights);
    return Boolean(night?.free);
  }

  function say(): void {
    if (range.checkIn && range.checkOut) {
      const count = nightsBetween(range.checkIn, range.checkOut);
      status.textContent = `Del ${sayDay(range.checkIn)} al ${sayDay(range.checkOut)}, ${count} ${count === 1 ? "noche" : "noches"}`;
    } else status.textContent = range.checkIn ? "Ahora elige el día de salida" : "Elige el día de entrada";
  }

  function paint(): void {
    say();
    for (const button of $$<HTMLButtonElement>("button[data-day]", grid)) {
      const day = button.dataset.day!;
      const night = nights.get(day);
      const open = selectable(day);
      button.setAttribute("aria-disabled", String(!open));
      const edge = day === range.checkIn || day === range.checkOut;
      button.classList.toggle("is-edge", edge);
      button.classList.toggle("is-inside", Boolean(range.checkOut) && day > range.checkIn && day < range.checkOut);
      button.setAttribute("aria-pressed", String(edge));
      button.tabIndex = day === focus ? 0 : -1;
      const priced = Boolean(night?.free) && day >= today;
      $(".day__rate", button)!.textContent = priced ? String(night!.rate) : "";
      $(".day__state", button)!.textContent = priced ? " dólares" : !night ? "" : open ? "solo salida" : "no disponible";
    }
    if (!$('button[tabindex="0"]', grid)) {
      const fallback = $<HTMLButtonElement>("button[data-day]", grid);
      if (fallback) fallback.tabIndex = 0;
    }
  }

  function draw(): void {
    prev.disabled = first <= monthOf(today);
    next.disabled = first >= lastMonth;
    grid.replaceChildren(...visibleMonths().map((month) => {
      const table = create("div", "month");
      table.setAttribute("role", "group");
      table.setAttribute("aria-label", sayMonth(month));
      table.append(create("p", "month__name", sayMonth(month)));
      const days = create("div", "month__grid");
      for (const name of WEEK) days.append(create("span", "month__week", name));
      const start = `${month}-01`;
      for (let day = start; monthOf(day) === month; day = addDays(day, 1)) {
        const button = create("button", "day");
        button.type = "button";
        button.dataset.day = day;
        if (day === start) button.classList.add(`day--from-${leadingBlanks(month) + 1}`);
        const [number, ...rest] = sayDay(day).split(" ");
        button.append(
          create("span", "day__number", number),
          create("span", "visually-hidden", ` ${rest.join(" ")}, `),
          create("span", "day__rate"),
          create("span", "visually-hidden day__state"),
        );
        days.append(button);
      }
      table.append(days);
      return table;
    }));
    paint();
  }

  async function fetchMonths(): Promise<void> {
    const mine = version;
    // Un mes más de los que se ven: la salida puede caer en el siguiente.
    const wanted = [...visibleMonths(), addMonths(visibleMonths().at(-1)!, 1)].filter((month) => !loaded.has(month));
    await Promise.all(wanted.map(async (month) => {
      loaded.add(month);
      try {
        const list = await options.load(month);
        if (mine === version) for (const night of list) nights.set(night.date, night);
      } catch {
        loaded.delete(month);
        if (mine === version) status.textContent = "No pudimos cargar los precios. Revisa tu conexión.";
      }
    }));
    if (mine === version && wanted.length) paint();
  }

  function show(month: string): void {
    first = month;
    draw();
    void fetchMonths();
  }

  function choose(day: string): void {
    if (!selectable(day)) return;
    if (!range.checkIn || range.checkOut || day <= range.checkIn) range = { checkIn: day, checkOut: "" };
    else range = { ...range, checkOut: day };
    focus = day;
    paint();
    options.onChange(range);
  }

  prev.addEventListener("click", () => show(addMonths(first, -1)));
  next.addEventListener("click", () => show(addMonths(first, 1)));
  grid.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-day]");
    if (button) choose(button.dataset.day!);
  });
  grid.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const current = (event.target as HTMLElement).dataset.day;
    if (!step || !current) return;
    event.preventDefault();
    const day = addDays(current, step);
    if (day < today || monthOf(day) > lastMonth) return;
    focus = day;
    const months = visibleMonths();
    if (monthOf(day) < months[0]! ) show(monthOf(day));
    else if (monthOf(day) > months.at(-1)!) show(addMonths(first, 1));
    else paint();
    $<HTMLButtonElement>(`button[data-day="${day}"]`, grid)?.focus();
  });

  let columns = 0;
  new ResizeObserver(() => {
    const now = visibleMonths().length;
    if (now === columns) return;
    columns = now;
    draw();
    void fetchMonths();
  }).observe(root);

  return {
    /** Al cambiar de habitación, los precios y los cupos son otros. */
    refresh() {
      version++;
      nights.clear();
      loaded.clear();
      paint();
      void fetchMonths();
    },
  };
}
