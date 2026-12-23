/** Fechas como texto AAAA-MM-DD. Así no intervienen ni la hora ni la zona del visitante. */

const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

export const addDays = (iso: string, days: number): string => {
  const date = utc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
export const nightsBetween = (from: string, to: string): number => Math.round((utc(to).getTime() - utc(from).getTime()) / 864e5);
export const monthOf = (iso: string): string => iso.slice(0, 7);
export const addMonths = (month: string, count: number): string => {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
};
/** Huecos antes del día 1, con la semana empezando en lunes. */
export const leadingBlanks = (month: string): number => (utc(`${month}-01`).getUTCDay() + 6) % 7;

const long = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", timeZone: "UTC" });
const title = new Intl.DateTimeFormat("es", { month: "long", year: "numeric", timeZone: "UTC" });
export const sayDay = (iso: string): string => long.format(utc(iso));
export const sayMonth = (month: string): string => title.format(utc(`${month}-01`));

export interface Night {
  date: string;
  rate: number;
  free: number;
}

/**
 * Último día en que se puede salir si se entra en `checkIn`: la mañana de la primera noche
 * ocupada, o el máximo de noches. Una noche ocupada sí sirve como día de salida.
 */
export function lastCheckOut(checkIn: string, nights: ReadonlyMap<string, Night>, maxNights: number): string {
  for (let count = 1; count <= maxNights; count++) {
    const day = addDays(checkIn, count);
    const night = nights.get(day);
    if (night && night.free === 0) return day;
  }
  return addDays(checkIn, maxNights);
}
