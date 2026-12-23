import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, addMonths, lastCheckOut, leadingBlanks, nightsBetween, sayDay, sayMonth, type Night } from "../src/lib/dates.ts";
import { depthAt } from "../src/lib/depth.ts";
import { lightAt, MAX_DEPTH, waterAt, waterTable } from "../src/lib/water.ts";

test("los días cruzan meses, años y bisiestos", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(nightsBetween("2026-12-30", "2027-01-02"), 3);
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
});

test("la semana empieza en lunes", () => {
  assert.equal(leadingBlanks("2026-12"), 1); // martes
  assert.equal(leadingBlanks("2027-02"), 0); // lunes
  assert.equal(leadingBlanks("2027-08"), 6); // domingo
});

test("los nombres salen en español", () => {
  assert.equal(sayDay("2026-12-24"), "24 de diciembre");
  assert.equal(sayMonth("2027-01"), "enero de 2027");
});

test("se puede salir la mañana de una noche ocupada, pero no después", () => {
  const nights = new Map<string, Night>();
  for (let i = 0; i < 40; i++) {
    const date = addDays("2027-01-01", i);
    nights.set(date, { date, rate: 100, free: i === 4 ? 0 : 1 });
  }
  assert.equal(lastCheckOut("2027-01-01", nights, 21), "2027-01-05");
  assert.equal(lastCheckOut("2027-01-06", nights, 21), "2027-01-27");
  assert.equal(lastCheckOut("2027-01-04", nights, 21), "2027-01-05");
});

test("la profundidad sigue al scroll sin saltos", () => {
  const points = [{ scroll: 100, depth: 0 }, { scroll: 300, depth: 10 }, { scroll: 300, depth: 10 }, { scroll: 500, depth: 30 }];
  assert.equal(depthAt(points, -50), 0);
  assert.equal(depthAt(points, 200), 5);
  assert.equal(depthAt(points, 300), 10);
  assert.equal(depthAt(points, 400), 20);
  assert.equal(depthAt(points, 9999), 30);
  assert.equal(depthAt([], 10), 0);
  let last = -1;
  for (let y = 0; y < 600; y += 5) {
    const depth = depthAt(points, y);
    assert.ok(depth >= last);
    last = depth;
  }
});

test("el agua solo se oscurece al bajar", () => {
  let last = Infinity;
  for (let depth = 0; depth <= MAX_DEPTH; depth += 0.5) {
    const [r, g, b] = waterAt(depth);
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(light <= last + 0.5, `a ${depth} m`);
    last = light;
  }
  assert.deepEqual(waterAt(-5), waterAt(0));
  assert.deepEqual(waterAt(999), waterAt(MAX_DEPTH));
  assert.equal(waterTable(64).length, 256);
  assert.equal(lightAt(0), 100);
  assert.ok(lightAt(20) < lightAt(10));
});

/* Contraste mínimo de WCAG AA sobre el agua donde se lee cada texto. */
const channel = (value: number): number => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: readonly number[]): number => 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
const contrast = (a: readonly number[], b: readonly number[]): number => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

test("la tinta contrasta con el agua en cada sección", () => {
  const navy = [4, 38, 63], foam = [230, 245, 243], buoy = [255, 225, 77];
  for (const depth of [0, 2, 3.5, 5]) assert.ok(contrast(navy, waterAt(depth)) >= 4.5, `navy a ${depth} m`);
  for (const depth of [8, 12, 16, 20, 24, 28, 32]) assert.ok(contrast(foam, waterAt(depth)) >= 4.5, `espuma a ${depth} m`);
  for (const depth of [12, 16, 20]) assert.ok(contrast(buoy, waterAt(depth)) >= 4.5, `boya a ${depth} m`);
});
