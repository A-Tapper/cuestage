import type { ProductTheme } from "../types/deck.js";

export type ThemeId =
  | "aurora-gold"
  | "obsidian-amber"
  | "graphite-electric"
  | "midnight-rose"
  | "deep-forest"
  | "royal-violet"
  | "carbon-crimson"
  | "ocean-teal"
  | "daylight-emerald"
  | "sand-ink"
  | "ice-cobalt"
  | "blush-plum";

export type BgStyle = "glow" | "mesh" | "grid" | "clean";

export const BG_STYLE_OPTIONS: { id: BgStyle; label: string; hint: string }[] = [
  { id: "glow", label: "Свечение", hint: "Атмосферные прожекторы" },
  { id: "mesh", label: "Градиент", hint: "Мягкие переливы цвета" },
  { id: "grid", label: "Сетка", hint: "Инженерная сетка + фокус" },
  { id: "clean", label: "Чистый", hint: "Ровный фон без засветки" }
];

export const QUICK_ACCENT_COLORS = [
  "#F59E0B",
  "#06B6D4",
  "#10B981",
  "#8B5CF6",
  "#F43F5E",
  "#3B82F6",
  "#EC4899",
  "#EF4444",
  "#14B8A6",
  "#EAB308"
];

export interface MoodTheme extends ProductTheme {
  id: ThemeId;
  name: string;
  polarity: "dark" | "light";
  bg: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  text: string;
  textMuted: string;
}

export const MOOD_THEMES: Record<ThemeId, MoodTheme> = {
  "aurora-gold": {
    id: "aurora-gold",
    name: "Аврора · Золото",
    polarity: "dark",
    bg: "#050814",
    surface: "rgba(18, 27, 50, 0.72)",
    surfaceSubtle: "rgba(255, 255, 255, 0.045)",
    border: "rgba(255, 255, 255, 0.11)",
    text: "#F8FAFC",
    textMuted: "#CBD5E1",
    accent: "#F59E0B",
    accentText: "#FDE68A",
    accentSoft: "rgba(245, 158, 11, 0.18)",
    accentBorder: "rgba(253, 224, 71, 0.36)",
    accentGlow: "rgba(56, 189, 248, 0.16)",
    accentGlowStrong: "rgba(99, 102, 241, 0.24)"
  },
  "obsidian-amber": {
    id: "obsidian-amber",
    name: "Обсидиан · Янтарь",
    polarity: "dark",
    bg: "#0B0D12",
    surface: "#141923",
    surfaceSubtle: "rgba(255, 255, 255, 0.04)",
    border: "rgba(255, 255, 255, 0.10)",
    text: "#F8FAFC",
    textMuted: "#94A3B8",
    accent: "#F59E0B",
    accentText: "#FCD34D",
    accentSoft: "rgba(245, 158, 11, 0.16)",
    accentBorder: "rgba(245, 158, 11, 0.42)",
    accentGlow: "rgba(245, 158, 11, 0.16)",
    accentGlowStrong: "rgba(245, 158, 11, 0.26)"
  },
  "graphite-electric": {
    id: "graphite-electric",
    name: "Графит · Электрик",
    polarity: "dark",
    bg: "#090D16",
    surface: "#121A2B",
    surfaceSubtle: "rgba(255, 255, 255, 0.04)",
    border: "rgba(148, 163, 184, 0.16)",
    text: "#F8FAFC",
    textMuted: "#94A3B8",
    accent: "#06B6D4",
    accentText: "#67E8F9",
    accentSoft: "rgba(6, 182, 212, 0.18)",
    accentBorder: "rgba(6, 182, 212, 0.45)",
    accentGlow: "rgba(6, 182, 212, 0.20)",
    accentGlowStrong: "rgba(59, 130, 246, 0.28)"
  },
  "midnight-rose": {
    id: "midnight-rose",
    name: "Полночь · Коралл",
    polarity: "dark",
    bg: "#0B0814",
    surface: "rgba(28, 18, 42, 0.78)",
    surfaceSubtle: "rgba(255, 255, 255, 0.045)",
    border: "rgba(255, 255, 255, 0.12)",
    text: "#FFF1F2",
    textMuted: "#CBD5E1",
    accent: "#F43F5E",
    accentText: "#FDA4AF",
    accentSoft: "rgba(244, 63, 94, 0.18)",
    accentBorder: "rgba(244, 63, 94, 0.45)",
    accentGlow: "rgba(244, 63, 94, 0.22)",
    accentGlowStrong: "rgba(168, 85, 247, 0.28)"
  },
  "deep-forest": {
    id: "deep-forest",
    name: "Лес · Неон",
    polarity: "dark",
    bg: "#06110D",
    surface: "rgba(13, 31, 24, 0.80)",
    surfaceSubtle: "rgba(255, 255, 255, 0.04)",
    border: "rgba(167, 243, 208, 0.14)",
    text: "#ECFDF5",
    textMuted: "#A7F3D0",
    accent: "#10B981",
    accentText: "#6EE7B7",
    accentSoft: "rgba(16, 185, 129, 0.18)",
    accentBorder: "rgba(16, 185, 129, 0.44)",
    accentGlow: "rgba(16, 185, 129, 0.20)",
    accentGlowStrong: "rgba(52, 211, 153, 0.26)"
  },
  "royal-violet": {
    id: "royal-violet",
    name: "Космос · Аметист",
    polarity: "dark",
    bg: "#0C091B",
    surface: "rgba(25, 20, 48, 0.78)",
    surfaceSubtle: "rgba(255, 255, 255, 0.045)",
    border: "rgba(196, 181, 253, 0.15)",
    text: "#F5F3FF",
    textMuted: "#C4B5FD",
    accent: "#8B5CF6",
    accentText: "#DDD6FE",
    accentSoft: "rgba(139, 92, 246, 0.20)",
    accentBorder: "rgba(167, 139, 250, 0.46)",
    accentGlow: "rgba(139, 92, 246, 0.22)",
    accentGlowStrong: "rgba(217, 70, 239, 0.26)"
  },
  "carbon-crimson": {
    id: "carbon-crimson",
    name: "Карбон · Рубин",
    polarity: "dark",
    bg: "#0D090A",
    surface: "rgba(28, 17, 20, 0.82)",
    surfaceSubtle: "rgba(255, 255, 255, 0.04)",
    border: "rgba(254, 202, 202, 0.13)",
    text: "#FEF2F2",
    textMuted: "#CBD5E1",
    accent: "#EF4444",
    accentText: "#FCA5A5",
    accentSoft: "rgba(239, 68, 68, 0.18)",
    accentBorder: "rgba(239, 68, 68, 0.46)",
    accentGlow: "rgba(239, 68, 68, 0.20)",
    accentGlowStrong: "rgba(249, 115, 22, 0.24)"
  },
  "ocean-teal": {
    id: "ocean-teal",
    name: "Океан · Бирюза",
    polarity: "dark",
    bg: "#041016",
    surface: "rgba(11, 31, 41, 0.80)",
    surfaceSubtle: "rgba(255, 255, 255, 0.04)",
    border: "rgba(153, 246, 228, 0.14)",
    text: "#F0FDFA",
    textMuted: "#99F6E4",
    accent: "#14B8A6",
    accentText: "#5EEAD4",
    accentSoft: "rgba(20, 184, 166, 0.18)",
    accentBorder: "rgba(20, 184, 166, 0.45)",
    accentGlow: "rgba(20, 184, 166, 0.20)",
    accentGlowStrong: "rgba(14, 165, 233, 0.26)"
  },
  "daylight-emerald": {
    id: "daylight-emerald",
    name: "Светлый · Изумруд",
    polarity: "light",
    bg: "#F6F7F4",
    surface: "#FFFFFF",
    surfaceSubtle: "#ECEEE8",
    border: "#D8DDD4",
    text: "#0F172A",
    textMuted: "#475569",
    accent: "#047857",
    accentText: "#065F46",
    accentSoft: "rgba(4, 120, 87, 0.10)",
    accentBorder: "rgba(4, 120, 87, 0.32)",
    accentGlow: "rgba(16, 185, 129, 0.10)",
    accentGlowStrong: "rgba(16, 185, 129, 0.16)"
  },
  "sand-ink": {
    id: "sand-ink",
    name: "Песочный · Чернила",
    polarity: "light",
    bg: "#F7F3EA",
    surface: "#FFFDF8",
    surfaceSubtle: "#EDE7DA",
    border: "#DDD5C4",
    text: "#141413",
    textMuted: "#57534E",
    accent: "#B45309",
    accentText: "#92400E",
    accentSoft: "rgba(180, 83, 9, 0.10)",
    accentBorder: "rgba(180, 83, 9, 0.30)",
    accentGlow: "rgba(245, 158, 11, 0.10)",
    accentGlowStrong: "rgba(217, 119, 6, 0.14)"
  },
  "ice-cobalt": {
    id: "ice-cobalt",
    name: "Лёд · Кобальт",
    polarity: "light",
    bg: "#EFF6FF",
    surface: "#FFFFFF",
    surfaceSubtle: "#E0ECFF",
    border: "#C7DBFA",
    text: "#0F172A",
    textMuted: "#475569",
    accent: "#2563EB",
    accentText: "#1D4ED8",
    accentSoft: "rgba(37, 99, 235, 0.10)",
    accentBorder: "rgba(37, 99, 235, 0.32)",
    accentGlow: "rgba(59, 130, 246, 0.12)",
    accentGlowStrong: "rgba(37, 99, 235, 0.18)"
  },
  "blush-plum": {
    id: "blush-plum",
    name: "Персик · Слива",
    polarity: "light",
    bg: "#FDF2F8",
    surface: "#FFFFFF",
    surfaceSubtle: "#F9E2EE",
    border: "#EBC8DA",
    text: "#1E1B2E",
    textMuted: "#6B5268",
    accent: "#BE185D",
    accentText: "#9D174D",
    accentSoft: "rgba(190, 24, 93, 0.10)",
    accentBorder: "rgba(190, 24, 93, 0.30)",
    accentGlow: "rgba(236, 72, 153, 0.11)",
    accentGlowStrong: "rgba(190, 24, 93, 0.16)"
  }
};

export const MOOD_THEME_LIST: MoodTheme[] = Object.values(MOOD_THEMES);

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim();
  const shortMatch = clean.match(/^#([0-9a-f]{3})$/i);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split("").map((ch) => parseInt(ch + ch, 16));
    return [r, g, b];
  }
  const fullMatch = clean.match(/^#([0-9a-f]{6})$/i);
  if (fullMatch) {
    const val = fullMatch[1];
    return [
      parseInt(val.slice(0, 2), 16),
      parseInt(val.slice(2, 4), 16),
      parseInt(val.slice(4, 6), 16)
    ];
  }
  return null;
}

export function hexToRgba(hex: string, alpha: number): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return `rgba(245, 158, 11, ${alpha})`;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function mixHexColor(hex: string, target: [number, number, number], ratio: number): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;
  const r = Math.round(rgb[0] + (target[0] - rgb[0]) * ratio);
  const g = Math.round(rgb[1] + (target[1] - rgb[1]) * ratio);
  const b = Math.round(rgb[2] + (target[2] - rgb[2]) * ratio);
  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, "0")).join("")}`;
}

export function resolveMoodTheme(
  themeId?: ThemeId,
  productTheme?: ProductTheme,
  accentOverride?: string
): MoodTheme {
  const base = themeId && MOOD_THEMES[themeId] ? MOOD_THEMES[themeId] : MOOD_THEMES["aurora-gold"];
  const withProduct = !themeId && productTheme ? { ...base, ...productTheme } : base;

  if (accentOverride && parseHexRgb(accentOverride)) {
    const isLight = withProduct.polarity === "light";
    return {
      ...withProduct,
      accent: accentOverride,
      accentText: isLight
        ? mixHexColor(accentOverride, [15, 23, 42], 0.28)
        : mixHexColor(accentOverride, [255, 255, 255], 0.52),
      accentSoft: hexToRgba(accentOverride, isLight ? 0.11 : 0.18),
      accentBorder: hexToRgba(accentOverride, isLight ? 0.34 : 0.44),
      accentGlow: hexToRgba(accentOverride, isLight ? 0.12 : 0.19),
      accentGlowStrong: hexToRgba(accentOverride, isLight ? 0.18 : 0.28)
    };
  }

  return withProduct;
}
