declare const __CUE_SAMPLE_ART__: boolean;
export const sampleArt = typeof __CUE_SAMPLE_ART__ !== "undefined" && __CUE_SAMPLE_ART__;

export function artworkUrl(key: string) {
  const extension = sampleArt ? "svg" : key === "logo-yellow" ? "png" : "webp";
  return `/brand/${key}.${extension}`;
}
