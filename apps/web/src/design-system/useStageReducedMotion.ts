import { useSyncExternalStore } from "react";

const preference = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : undefined;
function subscribe(notify: () => void) {
  preference?.addEventListener("change", notify);
  return () => preference?.removeEventListener("change", notify);
}

// The display may change accessibility settings while a show is running.
export function useStageReducedMotion() {
  return useSyncExternalStore(subscribe, () => preference?.matches ?? true, () => true);
}
