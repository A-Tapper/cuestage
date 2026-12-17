import type { ImageFitMode } from "@annual/shared";

export function getImageFitClass(fit?: ImageFitMode): string {
  if (fit === "cover") return "object-cover";
  if (fit === "fill") return "object-fill";
  return "object-contain";
}
