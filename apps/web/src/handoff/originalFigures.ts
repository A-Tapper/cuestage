type Values = Record<string, string>;
const numeric = (text: string) => {
  const match = text?.replace(/\s/g, "").replace("−", "-").replace(",", ".").match(/[+-]?\d+(?:\.\d+)?/);
  const number = Number(match?.[0]);
  return Number.isFinite(number) ? number : 0;
};
const clamp = (value: number) => Math.min(100, Math.max(0, value));

function plot(root: HTMLElement, id: string, edits: Values) {
  const lines = Array.from(root.querySelectorAll("polyline"));
  if (!lines.length || !lines.some((_, i) => edits["series" + (i + 1)] !== undefined)) return;
  const series = lines.map((_, i) => (edits["series" + (i + 1)] || "").trim().split(/\s+/).map(Number));
  const brand = id === "B43";
  if (series.some(row => row.length !== (brand ? 7 : 6) || !row.every(Number.isFinite))) {
    root.querySelector("svg")?.setAttribute("visibility", "hidden");
    return;
  }
  const all = series.flat();
  const min = Math.min(...all, 0);
  const range = Math.max(...all, 0) - min || 1;
  const top = brand ? 0 : 50;
  const y = (v: number) => top + (1 - (v - min) / range) * (brand ? 560 : 420);
  lines.forEach((line, i) => {
    const points = series[i].map((v, j) => [brand ? 40 + 176 * j : 60 + 320 * j, y(v)]);
    line.setAttribute("points", points.join(" "));
    if (!brand) {
      const field = root.querySelector('[data-field="' + (i ? "t4" : "t5") + '"]');
      const last = series[i][5];
      if (field) {
        field.setAttribute("y", String(y(last) + (i ? -32 : 40)));
        if (!edits[i ? "t4" : "t5"]) field.textContent = String(last);
      }
      if (i) root.querySelector("circle")?.setAttribute("cy", String(y(last)));
    }
  });
  if (brand) {
    for (let i = 0; i <= 5; i++) {
      const tick = root.querySelector('[data-field="n' + (i + 6) + '"]');
      if (tick) tick.textContent = Number((min + (5 - i) * range / 5).toPrecision(5)).toLocaleString("ru");
    }
  }
}

// Preserve the designer's original geometry until someone edits a bound value.
export function updateFigures(root: HTMLElement, id: string, defaults: Values, edits: Values) {
  plot(root, id, edits);
  const values = { ...defaults, ...edits };
  const segments = Array.from(root.querySelectorAll<HTMLElement>("[data-value-slot]"));
  const read = (el: HTMLElement) => numeric(values[el.dataset.valueSlot!]);
  const props = new Set(segments.map(el => el.dataset.valueProp!));
  for (const prop of props) {
    const group = segments.filter(el => el.dataset.valueProp === prop);
    if (!group.some(el => el.dataset.valueSlot!.split(" ").some(key => key in edits)) &&
        !(id === "plan-fact" && ("t8" in edits || "t11" in edits))) continue;
    if (prop === "conic-gradient") {
      const parts = group[0].dataset.valueSlot!.split(" ").map(k => Math.max(0, numeric(values[k])));
      const total = parts.reduce((a, b) => a + b, 0);
      const first = 100 * parts[0] / (total || 1);
      const end = 100 * (parts[0] + parts[1]) / (total || 1);
      group[0].style.background = total
        ? `conic-gradient(var(--v) 0 ${first}%, var(--y) ${first}% ${end}%, var(--lil) ${end}% 100%)` : "none";
      continue;
    }
    const sums = new Map<Element, number>();
    for (const el of group) {
      const parent = el.parentElement!;
      sums.set(parent, (sums.get(parent) || 0) + Math.max(0, read(el)));
    }
    const magnitude = Math.max(...group.map(el => Math.abs(read(el)))) || 1;
    const total = group.reduce((sum, el) => sum + Math.max(0, read(el)), 0) || 1;
    let offset = 0;
    for (const el of group) {
      const key = el.dataset.valueSlot!;
      const n = read(el);
      if (prop === "--v") {
        const part = 100 * Math.max(0, n) / total;
        el.style.setProperty(prop, String(part));
        el.setAttribute("stroke-dashoffset", String(-offset));
        offset += part;
        continue;
      }
      let percent = 100 * n / magnitude;
      if (id === "plan-fact") {
        const goal = key === "n7" ? numeric(values.t8) : key === "n10" ? numeric(values.t11) : 100;
        percent = goal > 0 ? n * 100 / goal : 0;
      } else if (id === "B41") percent = 95 * n / (Math.max(...sums.values()) || 1);
      else if (id === "B42" && prop === "--h") {
        el.classList.toggle("n", n < 0);
        percent = Math.min(n < 0 ? 14 : 60, Math.abs(percent) * .6);
      } else if (prop === "--h") percent *= .9;
      else if (id === "hbars" && values[key].includes("%")) percent = n;
      el.style.setProperty(prop, clamp(percent) + "%");
    }
  }
}
