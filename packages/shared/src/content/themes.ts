import type { ProductTheme } from "../types/deck.js";

export interface ThemePreset {
  id: string;
  name: string;
  theme: ProductTheme;
}

export const AURORA_THEME_PRESETS: ThemePreset[] = [
  {
    id: "indigo",
    name: "Индиго",
    theme: {
      accent: "#6366F1",
      accentText: "#A5B4FC",
      accentSoft: "rgba(99, 102, 241, 0.18)",
      accentBorder: "rgba(99, 102, 241, 0.45)",
      accentGlow: "rgba(99, 102, 241, 0.24)",
      accentGlowStrong: "rgba(99, 102, 241, 0.34)"
    }
  },
  {
    id: "cyan",
    name: "Циан",
    theme: {
      accent: "#06B6D4",
      accentText: "#67E8F9",
      accentSoft: "rgba(6, 182, 212, 0.18)",
      accentBorder: "rgba(6, 182, 212, 0.45)",
      accentGlow: "rgba(6, 182, 212, 0.24)",
      accentGlowStrong: "rgba(6, 182, 212, 0.34)"
    }
  },
  {
    id: "emerald",
    name: "Изумруд",
    theme: {
      accent: "#10B981",
      accentText: "#6EE7B7",
      accentSoft: "rgba(16, 185, 129, 0.18)",
      accentBorder: "rgba(16, 185, 129, 0.45)",
      accentGlow: "rgba(16, 185, 129, 0.24)",
      accentGlowStrong: "rgba(16, 185, 129, 0.34)"
    }
  },
  {
    id: "amber",
    name: "Золото",
    theme: {
      accent: "#F59E0B",
      accentText: "#FCD34D",
      accentSoft: "rgba(245, 158, 11, 0.18)",
      accentBorder: "rgba(245, 158, 11, 0.45)",
      accentGlow: "rgba(245, 158, 11, 0.22)",
      accentGlowStrong: "rgba(245, 158, 11, 0.34)"
    }
  },
  {
    id: "rose",
    name: "Коралл",
    theme: {
      accent: "#F43F5E",
      accentText: "#FDA4AF",
      accentSoft: "rgba(244, 63, 94, 0.18)",
      accentBorder: "rgba(244, 63, 94, 0.45)",
      accentGlow: "rgba(244, 63, 94, 0.24)",
      accentGlowStrong: "rgba(244, 63, 94, 0.34)"
    }
  },
  {
    id: "violet",
    name: "Фиолет",
    theme: {
      accent: "#8B5CF6",
      accentText: "#C4B5FD",
      accentSoft: "rgba(139, 92, 246, 0.18)",
      accentBorder: "rgba(139, 92, 246, 0.45)",
      accentGlow: "rgba(139, 92, 246, 0.24)",
      accentGlowStrong: "rgba(139, 92, 246, 0.34)"
    }
  },
  {
    id: "blue",
    name: "Сапфир",
    theme: {
      accent: "#3B82F6",
      accentText: "#93C5FD",
      accentSoft: "rgba(59, 130, 246, 0.18)",
      accentBorder: "rgba(59, 130, 246, 0.45)",
      accentGlow: "rgba(59, 130, 246, 0.24)",
      accentGlowStrong: "rgba(59, 130, 246, 0.34)"
    }
  },
  {
    id: "pink",
    name: "Маджента",
    theme: {
      accent: "#EC4899",
      accentText: "#F9A8D4",
      accentSoft: "rgba(236, 72, 153, 0.18)",
      accentBorder: "rgba(236, 72, 153, 0.45)",
      accentGlow: "rgba(236, 72, 153, 0.22)",
      accentGlowStrong: "rgba(236, 72, 153, 0.34)"
    }
  }
];
