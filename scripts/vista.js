/**
 * Go Live solo entrega archivos: no ejecuta Django. Este guion responde en su lugar, con los
 * precios y cupos que `npm run vista` guardó en datos.json. No forma parte del sitio publicado.
 */
const ask = window.fetch.bind(window);
const saved = ask("/datos.json").then((response) => response.json());
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const NOTICE = "Esta es la vista de Go Live y no guarda nada. Para reservar de verdad, abre el proyecto con F5.";

/** Porcentaje de una cantidad en centavos. Con enteros no se pierde ninguno al redondear. */
const share = (cents, rate) => Math.round((cents * Math.round(rate * 100)) / 100);

/** La misma cuenta que hace apps/bookings/pricing.py. */
function quote(data, query) {
  const guests = Number(query.get("guests"));
  const nights = data.rooms[query.get("room")].days
    .filter(({ date }) => date >= query.get("check_in") && date < query.get("check_out"));
  const lodging = nights.reduce((sum, { rate }) => sum + rate * 100, 0);
  const discountRate = data.discounts.find(([minimum]) => nights.length >= minimum)?.[1] ?? 0;
  const discount = share(lodging, discountRate);
  const times = { stay: 1, night: nights.length, guest: guests };
  const extras = query.getAll("extras").map((slug) => {
    const { name, price, charge } = data.extras[slug];
    return { name, amount: price * times[charge] };
  });
  const taxable = lodging - discount + extras.reduce((sum, { amount }) => sum + amount * 100, 0);
  const tax = share(taxable, data.tax);
  return {
    available: nights.every(({ free }) => free > 0),
    nights: nights.map(({ date, rate }) => ({ date, rate })),
    nightsTotal: lodging / 100,
    discountRate,
    discount: discount / 100,
    extras,
    tax: tax / 100,
    total: (taxable + tax) / 100,
  };
}

window.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  const [, api, resource, slug] = url.pathname.split("/");
  if (options?.method === "POST") return reply({ errors: { __all__: [NOTICE] } }, 503);
  if (api !== "api") return ask(input, options);
  const data = await saved;
  if (resource === "cotizar") return reply(quote(data, url.searchParams));
  const month = url.searchParams.get("mes");
  return reply({ days: data.rooms[slug].days.filter(({ date }) => date.startsWith(month)) });
};

/* La página se guardó otro día: el calendario empieza hoy, con la fecha de Nicaragua. */
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Managua" }).format(new Date());
for (const form of document.querySelectorAll('form[method="post"]')) {
  if (form.dataset.today) form.dataset.today = today;
  else form.addEventListener("submit", (event) => {
    event.preventDefault();
    form.querySelector(".error--form").textContent = NOTICE;
  });
}
