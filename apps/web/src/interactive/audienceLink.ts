import type { PublicPresentationConfig } from "@annual/shared";

export function audienceLink(deck: PublicPresentationConfig) {
  const base = deck.publicUrl || (typeof window === "undefined" ? "" : window.location.origin);
  return base.replace(/\/$/, "") + "/join/" + encodeURIComponent(deck.id || "");
}

// A phone scanning a loopback link would try to connect to itself.
export function needsLocalViewer(url:string) {
  try {
    const {hostname,protocol} = new URL(url);
    return !["http:","https:"].includes(protocol) || /^(localhost\.?|127\..*|0\.0\.0\.0|\[::1\]|\[::\])$/i.test(hostname);
  } catch {
    return true;
  }
}
