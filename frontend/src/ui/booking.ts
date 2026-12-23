import { $, $$, clamp } from "../lib/env.ts";
import { nightsBetween, type Night } from "../lib/dates.ts";
import { createCalendar, type Range } from "./calendar.ts";

interface QuoteResponse {
  available: boolean;
  nights: { date: string; rate: number }[];
  nightsTotal: number;
  discountRate: number;
  discount: number;
  extras: { name: string; amount: number }[];
  tax: number;
  total: number;
}
type Errors = Record<string, string[]>;

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (value: number): string => `US$${(Number.isInteger(value) ? whole : cents).format(value)}`;

/** Mejora el formulario de reserva. Sin JavaScript sigue funcionando con campos de fecha normales. */
export function setupBooking(form: HTMLFormElement): void {
  const checkIn = $<HTMLInputElement>("[name=check_in]", form)!;
  const checkOut = $<HTMLInputElement>("[name=check_out]", form)!;
  const guests = $<HTMLInputElement>("[name=guests]", form)!;
  const submit = $<HTMLButtonElement>("[data-submit]", form)!;
  const lines = $("[data-receipt-lines]", form)!;
  const hint = $("[data-receipt-hint]", form)!;
  const hintText = hint.textContent;
  const room = (): HTMLInputElement => $<HTMLInputElement>("[name=room]:checked", form)!;

  function showErrors(errors: Errors): void {
    for (const slot of $$("[data-error]", form)) {
      const name = slot.dataset.error!;
      slot.textContent = errors[name]?.[0] ?? "";
      const field = $<HTMLInputElement>(`[name="${name}"]:not([type=radio])`, form);
      field?.toggleAttribute("aria-invalid", Boolean(errors[name]));
    }
  }

  /* Huéspedes */
  const limitGuests = (): void => {
    guests.max = room().dataset.guests ?? "2";
    guests.value = String(clamp(Number(guests.value) || 1, 1, Number(guests.max)));
    for (const button of $$<HTMLButtonElement>("[data-step]", form)) {
      const after = Number(guests.value) + Number(button.dataset.step);
      button.disabled = after < 1 || after > Number(guests.max);
    }
  };
  for (const button of $$("[data-step]", form)) {
    button.addEventListener("click", () => {
      guests.value = String(Number(guests.value) + Number(button.dataset.step));
      limitGuests();
      schedule();
    });
  }

  /* Precio */
  let request: AbortController | null = null;
  let timer = 0;

  function receipt(quote: QuoteResponse): void {
    const count = quote.nights.length;
    const rows: [string, string, string?][] = [
      [`${count} ${count === 1 ? "noche" : "noches"} en ${$(".depth__name", room().parentElement!)!.textContent}`, usd(quote.nightsTotal)],
    ];
    if (quote.discount) rows.push([`Descuento del ${Math.round(quote.discountRate * 100)} % por quedarte más`, `−${usd(quote.discount)}`]);
    for (const extra of quote.extras) rows.push([extra.name, usd(extra.amount)]);
    rows.push(["Impuestos (IVA 15 %)", usd(quote.tax)], ["Total", usd(quote.total), "receipt__total"]);
    lines.replaceChildren(...rows.map(([name, amount, css]) => {
      const row = document.createElement("div");
      if (css) row.className = css;
      const term = document.createElement("dt"), value = document.createElement("dd");
      term.textContent = name;
      value.textContent = amount;
      row.append(term, value);
      return row;
    }));
    submit.textContent = `Reservar por ${usd(quote.total)}`;
  }

  async function price(): Promise<void> {
    request?.abort();
    if (!checkIn.value || !checkOut.value) {
      lines.hidden = true;
      hint.hidden = false;
      hint.textContent = hintText;
      submit.textContent = "Reservar";
      return;
    }
    request = new AbortController();
    const query = new URLSearchParams({ room: room().value, check_in: checkIn.value, check_out: checkOut.value, guests: guests.value });
    for (const extra of $$<HTMLInputElement>("[name=extras]:checked", form)) query.append("extras", extra.value);
    try {
      const response = await fetch(`${form.dataset.quoteUrl}?${query}`, { signal: request.signal, headers: { Accept: "application/json" } });
      const body = (await response.json()) as QuoteResponse & { errors?: Errors };
      if (!response.ok) {
        showErrors(body.errors ?? {});
        return;
      }
      showErrors(body.available ? {} : { __all__: ["No queda una misma habitación libre todas esas noches. Prueba otras fechas u otra profundidad."] });
      submit.disabled = !body.available;
      receipt(body);
      lines.hidden = false;
      hint.hidden = true;
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
      hint.hidden = false;
      hint.textContent = "No pudimos calcular el precio. Revisa tu conexión y vuelve a elegir las fechas.";
    }
  }
  const schedule = (): void => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void price(), 160);
  };

  /* Fechas */
  $("[data-native-dates]", form)!.hidden = true;
  const calendar = createCalendar({
    root: $("[data-calendar]", form)!,
    today: form.dataset.today!,
    windowDays: Number(form.dataset.window),
    maxNights: Number(form.dataset.maxNights),
    initial: { checkIn: checkIn.value, checkOut: checkOut.value },
    async load(month) {
      const url = form.dataset.calendarUrl!.replace("SLUG", room().value);
      const response = await fetch(`${url}?mes=${month}`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(String(response.status));
      return ((await response.json()) as { days: Night[] }).days;
    },
    onChange(range: Range) {
      submit.disabled = false;
      checkIn.value = range.checkIn;
      checkOut.value = range.checkOut;
      showErrors({});
      schedule();
    },
  });

  form.addEventListener("change", (event) => {
    const name = (event.target as HTMLInputElement).name;
    if (name === "room") {
      limitGuests();
      calendar.refresh();
    }
    if (["room", "extras", "guests"].includes(name)) {
      limitGuests();
      schedule();
    }
  });

  /* Envío */
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.getAttribute("aria-busy") === "true") return;
    submit.setAttribute("aria-busy", "true");
    const label = submit.textContent;
    submit.textContent = "Reservando…";
    try {
      const response = await fetch(form.action, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
      const body = (await response.json()) as { url?: string; errors?: Errors };
      if (response.ok && body.url) {
        location.assign(body.url);
        return;
      }
      showErrors(body.errors ?? { __all__: ["No pudimos completar la reserva. Vuelve a intentarlo."] });
      if (response.status === 409) calendar.refresh();
      const firstError = $$("[data-error]", form).find((slot) => slot.textContent);
      firstError?.scrollIntoView({ block: "center", behavior: "smooth" });
      firstError?.parentElement?.querySelector<HTMLElement>('button[data-day][tabindex="0"], .field input, .field textarea')?.focus({ preventScroll: true });
    } catch {
      showErrors({ __all__: ["No hay conexión. Tu reserva no se envió: vuelve a intentarlo cuando regrese."] });
    }
    submit.removeAttribute("aria-busy");
    submit.textContent = label;
  });

  /* Al volver atrás, el navegador puede devolver la página tal como quedó al enviarla. */
  addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    submit.removeAttribute("aria-busy");
    calendar.refresh();
    schedule();
  });

  limitGuests();
  if (checkIn.value && checkOut.value && nightsBetween(checkIn.value, checkOut.value) > 0) schedule();
}
