// Only pages that actually prepare a deck opt in. Never take over another app's worker.
const script = "/cue-media-sw.js";
const prefix = "cuestage-media-";
const noop = () => {};
let current: { id: string; stop: () => void; active: boolean } | undefined;

export function mediaCacheActive(): boolean {
  return !!current?.active;
}

function ours(worker: ServiceWorker | null | undefined) {
  return worker?.scriptURL === new URL(script, location.origin).href;
}

function send(worker: ServiceWorker, message: object): Promise<boolean> {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 2500);
    channel.port1.onmessage = event => finish(event.data === true);
    worker.postMessage(message, [channel.port2]);
  });
}

async function connect() {
  const sw = navigator.serviceWorker;
  const existing = await sw.getRegistration("/");
  if ([existing?.active, existing?.waiting, existing?.installing, sw.controller].some(w => w && !ours(w))) return;
  await sw.register(script, { scope: "/", updateViaCache: "none" });
  if (!sw.controller) await new Promise<void>(resolve => {
    const done = () => {
      sw.removeEventListener("controllerchange", done);
      clearTimeout(timeout);
      resolve();
    };
    const timeout = setTimeout(done, 3000);
    sw.addEventListener("controllerchange", done);
  });
  return ours(sw.controller) ? sw.controller : undefined;
}

/** Scope is a non-secret user/deck identity, never an access token. */
export async function openMediaCache(scope: string): Promise<() => void> {
  current?.stop();
  if (!scope || !window.isSecureContext || !crypto.randomUUID || !("caches" in window)) return noop;
  let sw: ServiceWorkerContainer;
  try { sw = navigator.serviceWorker; } catch { return noop; }
  if (!sw) return noop;
  const id = crypto.randomUUID();
  let interval: number | undefined;
  function close() {
    try { if (ours(sw.controller)) sw.controller?.postMessage({ type: "cue:close", id }); } catch { /* worker evicted */ }
  }
  function stop() {
    if (current?.id !== id) return;
    current = undefined;
    window.clearInterval(interval);
    sw.removeEventListener("message", onMessage);
    sw.removeEventListener("controllerchange", renew);
    window.removeEventListener("pagehide", close);
    window.removeEventListener("pageshow", renew);
    close();
  }
  function onMessage(event: MessageEvent) {
    if (event.source !== sw.controller || current?.id !== id) return;
    if (event.data?.type === "cue:cleared") stop();
    if (event.data?.type === "cue:storage-error") current.active = false;
  }
  function renew() {
    if (current?.id !== id) return;
    try {
      if (ours(sw.controller)) sw.controller?.postMessage({ type: "cue:open", id, scope });
    } catch { current.active = false; }
  }
  current = { id, stop, active: false };
  try {
    const worker = await Promise.race([connect(), new Promise<undefined>(resolve => setTimeout(resolve, 5000))]);
    if (worker && current?.id === id) {
      sw.addEventListener("message", onMessage);
      if (await send(worker, { type: "cue:open", id, scope }) && current?.id === id) {
        current.active = true;
        // A worker can be evicted at any time. Re-enrol only while this view is mounted.
        interval = window.setInterval(renew, 20_000);
        sw.addEventListener("controllerchange", renew);
        window.addEventListener("pagehide", close);
        window.addEventListener("pageshow", renew);
        return stop;
      }
    }
  } catch { /* Insecure origins, disabled workers or storage: keep ordinary network playback. */ }
  stop();
  return noop;
}

export async function clearMediaCache(): Promise<void> {
  current?.stop();
  try {
    const sw = navigator.serviceWorker;
    const worker = sw?.controller ?? (await sw?.getRegistration("/"))?.active;
    if (worker && ours(worker) && await send(worker, { type: "cue:clear" })) return;
    for (const name of await caches.keys()) if (name.startsWith(prefix)) await caches.delete(name);
  } catch { /* Cache Storage may be disabled. Never block sign-out. */ }
}
