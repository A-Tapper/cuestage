import { useEffect, useState } from "react";

interface AnimatedMetricProps {
  value: string;
  durationMs?: number;
}

function parseMetric(raw: string) {
  if (/[\r\n]/.test(raw)) return null;
  const match = /^([^0-9\-]*)([\-]?[0-9\s]+[.,]?[0-9]*)(.*)$/.exec(raw.trim());
  if (!match) return null;
  const prefix = match[1] || "";
  const numStr = match[2];
  const suffix = match[3] || "";
  const hasSpaces = /\s/.test(numStr);
  const commaDecimal = numStr.includes(",") && !numStr.includes(".");
  const normalized = numStr.replace(/\s+/g, "").replace(",", ".");
  const target = Number(normalized);
  if (!Number.isFinite(target)) return null;
  const decPart = normalized.split(".")[1];
  const decimals = decPart ? decPart.length : 0;
  return { prefix, target, suffix, decimals, hasSpaces, commaDecimal };
}

function formatNumber(
  val: number,
  decimals: number,
  hasSpaces: boolean,
  commaDecimal: boolean
): string {
  const fixed = val.toFixed(decimals);
  let [intPart, decPart] = fixed.split(".");
  if (hasSpaces) {
    intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }
  if (!decPart) return intPart;
  return `${intPart}${commaDecimal ? "," : "."}${decPart}`;
}

export function AnimatedMetric({ value, durationMs = 550 }: AnimatedMetricProps) {
  const parsed = parseMetric(value);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (!parsed) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const frame = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = parsed.target * eased;
      const formatted = formatNumber(
        progress >= 1 ? parsed.target : current,
        parsed.decimals,
        parsed.hasSpaces,
        parsed.commaDecimal
      );
      setDisplay(`${parsed.prefix}${formatted}${parsed.suffix}`);
      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return <span>{display}</span>;
}
