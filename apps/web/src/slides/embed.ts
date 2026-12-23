// No allow-top-navigation: an embedded page must not replace the presenter's or viewer's tab.
export const EMBED_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation";

// allow-scripts with allow-same-origin would let a page from our own origin drop the sandbox.
export function embedSrc(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, location.href);
    return /^https?:$/.test(url.protocol) && url.origin !== location.origin ? url.href : undefined;
  } catch {
    return undefined;
  }
}
