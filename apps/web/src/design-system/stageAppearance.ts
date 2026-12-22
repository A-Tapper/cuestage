import { resolveMoodTheme, type MoodTheme, type Product, type Slide, type SlideBackgroundImage } from "@annual/shared";

export function uploadedMedia(value?: string) {
  return typeof value === "string" && /^\/uploads\/[\w-]+\.[a-z0-9]+$/i.test(value) ? value : undefined;
}

export function slidePicture(slide?: Slide): SlideBackgroundImage | undefined {
  if (slide?.layout === "interactive") {
    const style = slide.data.style;
    const url = style?.background === "image" && uploadedMedia(style.backgroundImageUrl);
    return url ? { url, fit: style.backgroundImageFit, tone: style.backgroundImageTone } : undefined;
  }
  return uploadedMedia(slide?.backgroundImage?.url) ? slide?.backgroundImage : undefined;
}

export function pictureTone(picture: SlideBackgroundImage, slide?: Slide, ink?: string) {
  if (typeof picture.tone === "number") return Math.max(-100, Math.min(100, picture.tone));
  // Keep the contrast of interactive backgrounds saved before this control existed.
  if (slide?.layout !== "interactive") return 0;
  return inkOn(backgroundHex(slide.data.style?.textColor) || ink || "#000000") === "#ffffff" ? 56 : -56;
}

export function hasAppearanceOverride(slide: Slide) {
  return Boolean(slide.titleStyle || slide.transitionMs !== undefined || slide.themeOverride || slide.bgStyle || slide.accentOverride || slidePicture(slide) ||
    (slide.layout === "interactive" && (slide.data.backgroundColor || hasActivityStyle(slide.data.style))));
}

export function hasActivityStyle(style?: object) {
  return style && Object.values(style).some(value => value !== undefined);
}

export function backgroundHex(value?: string) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

// Choose the higher contrast of black and white using relative luminance.
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

function onBackground(theme: MoodTheme, bg: string): MoodTheme {
  const ink = inkOn(bg);
  const light = ink === "#000000";
  return {
    ...theme, bg, text: ink, textMuted: ink, accentText: ink,
    polarity: light ? "light" : "dark",
    surfaceSubtle: light ? "rgba(255,255,255,.32)" : "rgba(0,0,0,.24)"
  };
}

export function stageAppearance(slide?: Slide, product?: Product) {
  const theme = resolveMoodTheme(
    slide?.themeOverride ?? product?.themeId,
    product?.theme,
    slide?.accentOverride ?? product?.accentOverride
  );
  if (slide?.layout !== "interactive") return { theme, swatch: theme.bg };

  // Imported packs can carry a dormant theme. Keep their original styling until
  // a classic theme is chosen or the author overrides a specific property.
  const classic = !slide.design && Boolean(slide.themeOverride || product?.themeId);
  const background = backgroundHex(slide.data.backgroundColor);
  const fill = slide.data.style?.background;
  const ownFill = fill && fill !== "color";
  const liveBackground = classic || Boolean(background || slide.bgStyle || ownFill);
  const liveAccent = classic || Boolean(slide.accentOverride || (!slide.design && product?.accentOverride));
  const packBg = slide.design === "juicy" ? "#2b1d86" : slide.design === "brand" ? "#5848c3" : "#ede8f6";
  const swatch = background ?? (classic ? theme.bg : packBg);
  return {
    theme: background || ownFill || (!classic && slide.bgStyle) ? onBackground(theme, swatch) : theme,
    swatch, background, liveBackground, liveAccent,
    accentInk: inkOn(theme.accent)
  };
}
