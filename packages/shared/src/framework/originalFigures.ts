// The source rings label percentages, not arbitrary weights. Public clients
// have no access to sample data, so edited shares must be supplied together.
const shares = new Map([
  ["B40", ["n7", "n8", "n9", "n10"]],
  ["J24", ["n6", "n9", "n12"]],
  ["donut", ["n7", "n9", "n11"]],
]);

export function originalShareKeys(id: string): readonly string[] | undefined {
  return shares.get(id);
}

function percentage(text?: string) {
  const match = text?.trim().match(/^\+?(\d+(?:[.,]\d+)?)\s*%?$/);
  return match ? Number(match[1].replace(",", ".")) : NaN;
}

export function originalFigureError(id: string, edits: Record<string, string>): string | undefined {
  const keys = originalShareKeys(id);
  if (!keys || !keys.some(k => Object.hasOwn(edits, k)) && !(id === "donut" && Object.hasOwn(edits, "n4"))) return;
  const parts = keys.map(key => percentage(edits[key]));
  if (!parts.every(n => n >= 0 && n <= 100))
    return id + " · Укажите все доли (" + keys.join(", ") + ") числами от 0 до 100%.";
  const sum = parts.reduce((a,b) => a + b, 0);
  if (Math.abs(sum - 100) > 1e-9)
    return id + " · Сумма долей должна быть 100%. Сейчас " + Number(sum.toPrecision(12)) + "%.";
  if (id === "donut" && edits.n4 !== undefined && percentage(edits.n4) !== parts[0])
    return "donut · Доля в центре (n4) должна совпадать с первой долей (n7).";
}
