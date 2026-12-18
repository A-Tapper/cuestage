declare const __CUE_SAMPLE_ART__: boolean;
declare const __CUE_LOCAL_KEYS__: string[];
const localKeys = typeof __CUE_LOCAL_KEYS__ === "undefined" ? undefined : new Set(__CUE_LOCAL_KEYS__);
export const sampleArt = typeof __CUE_SAMPLE_ART__ !== "undefined" && __CUE_SAMPLE_ART__;

export function artworkUrl(key: string) {
  const vector = sampleArt || key === "pattern-light" || (localKeys && !localKeys.has(key));
  const extension = vector ? "svg" : key.startsWith("logo-") ? "png" : "webp";
  return `/brand/${key}.${extension}`;
}
