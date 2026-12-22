import type { CSSProperties } from "react";
import type { SlideTextStyle } from "@annual/shared";

export const slideFonts = ["T-Sans", "Arial", "Georgia", "Times New Roman", "Verdana", "Courier New"] as const;

export function slideText(style?: SlideTextStyle, responsive = false) {
  const css: CSSProperties = {};
  if (!style) return css;
  if (style.family && slideFonts.includes(style.family)) css.fontFamily = style.family;
  if (typeof style.size === "number" && Number.isFinite(style.size)) {
    const px = Math.max(8, Math.min(160, style.size));
    css.fontSize = responsive ? px / 12.8 + "cqw" : px + "px";
  }
  if (typeof style.bold === "boolean") css.fontWeight = style.bold ? 700 : 400;
  if (typeof style.italic === "boolean") css.fontStyle = style.italic ? "italic" : "normal";
  if (typeof style.underline === "boolean") css.textDecoration = style.underline ? "underline" : "none";
  if (style.color && /^#[0-9a-f]{6}$/i.test(style.color)) css.color = style.color;
  return css;
}

export function titleAttributes(style?: SlideTextStyle) {
  if (!style) return {};
  const entries = Object.entries(slideText(style));
  return {
    "data-title-style": entries.map(([key]) => key).join(" "),
    style: Object.fromEntries(entries.map(([key, value]) => ["--title-" + key, value])) as CSSProperties
  };
}
