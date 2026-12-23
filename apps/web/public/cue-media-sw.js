// Only immutable same-origin uploads. Never cache pages, APIs, bearer requests, or brand assets.
// CacheStorage is readable by other tabs on this origin, so never put private bytes there in
// plaintext. A non-extractable, worker-only key dies on restart/logout. This is not offline mode.
const prefix = "cuestage-media-";
const chunkSize = 1024 * 1024;
const views = new Map();
const writing = new Set();
let store;
let clearing = Promise.resolve();

async function purge() {
  for (const name of await caches.keys()) if (name.startsWith(prefix)) await caches.delete(name);
}

async function createStore() {
  await clearing;
  await purge(); // Ciphertext from an evicted worker is no longer usable.
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const cache = await caches.open(prefix + crypto.randomUUID());
  return { cache, key };
}

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

async function message(client, data) {
  if (data.type === "cue:clear") {
    views.clear();
    const previous = store;
    store = undefined;
    clearing = Promise.allSettled([clearing, previous]).then(purge);
    for (const page of await self.clients.matchAll()) page.postMessage({ type: "cue:cleared" });
    await clearing;
    return true;
  }
  if (data.type === "cue:close") {
    if (views.get(client.id)?.id === data.id) views.delete(client.id);
    return true;
  }
  if (data.type !== "cue:open" || !data.id || !data.scope) return false;
  const existing = views.get(client.id);
  if (existing?.id === data.id) return true;
  const view = { id: data.id };
  views.set(client.id, view);
  try {
    store ??= createStore().catch(error => { store = undefined; throw error; });
    const [session, digest, pages] = await Promise.all([
      store, crypto.subtle.digest("SHA-256", new TextEncoder().encode(data.scope)), self.clients.matchAll()
    ]);
    for (const id of views.keys()) if (!pages.some(p => p.id === id)) views.delete(id);
    if (views.get(client.id) !== view) return false;
    view.base = self.location.origin + "/.cue-cache/" + Array.from(new Uint8Array(digest)).join("-");
    view.session = session;
    return true;
  } catch {
    if (views.get(client.id) === view) views.delete(client.id);
    return false;
  }
}

self.addEventListener("message", event => {
  if (event.source?.type !== "window" || !event.data?.type?.startsWith("cue:")) return;
  event.waitUntil(message(event.source, event.data).catch(() => false).then(ok => event.ports[0]?.postMessage(ok)));
});

// Authenticate the URL, version and position of every encrypted block, including the last one.
function params(base, meta, index, iv) {
  const additionalData = new TextEncoder().encode(JSON.stringify([base, meta.etag, meta.size, meta.id, index]));
  return { name: "AES-GCM", additionalData, iv };
}

function block(base, meta, index) {
  return `${base}/${meta.id}/${index}`;
}

async function discard(cache, base, meta) {
  await cache.delete(base);
  for (let i = 0; i < Math.ceil(meta.size / chunkSize); i++) await cache.delete(block(base, meta, i));
}

// Apply backpressure instead of teeing a multi-hundred-MB video into an unbounded queue.
// The final read completes only after publication of the manifest. Cancellation never publishes it.
function save(response, base, view, clientId, meta) {
  const { cache, key } = view.session;
  const reader = response.body.getReader();
  let pending = new Uint8Array(Math.min(chunkSize, meta.size));
  let used = 0, index = 0, total = 0;
  writing.add(base);
  async function abandon() {
    if (!pending) return;
    pending = null;
    try { await discard(cache, base, { ...meta, size: index * chunkSize }); } catch { /* storage disabled */ }
    writing.delete(base);
  }
  const stream = new ReadableStream({
    async pull(controller) {
      let part;
      try { part = await reader.read(); } catch (error) { await abandon(); throw error; }
      if (pending && views.get(clientId) !== view) await abandon();
      if (pending) try {
        if (part.done) {
          if (total !== meta.size) await abandon();
          else {
            await cache.put(base, Response.json(meta));
            writing.delete(base);
          }
        } else {
          const bytes = part.value;
          for (let pos = 0; pos < bytes.length && pending;) {
            const n = Math.min(bytes.length - pos, pending.length - used, meta.size - total);
            if (n <= 0) { await abandon(); break; }
            pending.set(bytes.subarray(pos, pos + n), used);
            used += n; total += n; pos += n;
            if (used === pending.length || total === meta.size) {
              const iv = crypto.getRandomValues(new Uint8Array(12));
              const encrypted = await crypto.subtle.encrypt(params(base, meta, index, iv), key, pending.subarray(0, used));
              if (!pending) return;
              await cache.put(block(base, meta, index++), new Response(new Blob([iv, encrypted])));
              used = 0;
            }
          }
        }
      } catch {
        await abandon();
        (await self.clients.get(clientId))?.postMessage({ type: "cue:storage-error" });
      }
      if (part.done) controller.close(); else controller.enqueue(part.value);
    },
    async cancel(reason) { await Promise.allSettled([reader.cancel(reason), abandon()]); }
  });
  return new Response(stream, { headers: response.headers });
}

function rangeOf(range, size) {
  if (!range) return [0, size - 1];
  const m = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!m || (!m[1] && !m[2])) return;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start <= end) return [start, end];
}

async function replay(req, base, session, meta, headers) {
  const range = req.headers.get("range");
  const bounds = rangeOf(range, meta.size);
  if (!bounds) return fetch(req);
  const [start, end] = bounds;
  let i = Math.floor(start / chunkSize);
  async function read() {
    const stored = await session.cache.match(block(base, meta, i));
    if (!stored) throw new Error("Media block evicted");
    const raw = new Uint8Array(await stored.arrayBuffer());
    const plain = await crypto.subtle.decrypt(params(base, meta, i, raw.subarray(0, 12)), session.key, raw.subarray(12));
    const offset = i++ * chunkSize;
    return new Uint8Array(plain).subarray(Math.max(0, start - offset), end - offset + 1);
  }
  // Detect stale or corrupt data before committing a response; retry the original request instead.
  let first = await read();
  const body = new ReadableStream({
    async pull(controller) {
      controller.enqueue(first || await read());
      first = null;
      if (i * chunkSize > end) controller.close();
    }
  });
  const out = new Headers(headers);
  out.set("Content-Length", String(end - start + 1));
  out.set("X-Cue-Media-Cache", "hit");
  if (range) out.set("Content-Range", `bytes ${start}-${end}/${meta.size}`);
  return new Response(body, { status: range ? 206 : 200, headers: out });
}

async function serve(req, view, clientId, path) {
  const base = view.base + path;
  const { cache } = view.session;
  const entry = await cache.match(base);
  if (entry) {
    const meta = await entry.json();
    // Same-origin scripts can write CacheStorage too. Bound iteration even for invalid manifests.
    if (!Number.isSafeInteger(meta.size) || meta.size <= 0 || meta.size > 2 ** 31 ||
        typeof meta.etag !== "string" || !/^[0-9a-f-]{36}$/.test(meta.id)) {
      await cache.delete(base);
      return fetch(req);
    }
    // HEAD runs the same permission checks as GET, including session expiry and end of live access.
    // Never use a cached response on a network failure, redirect, access denial or revision change.
    const check = await fetch(req.url, { method: "HEAD", cache: "no-store", credentials: req.credentials,
      redirect: "error", signal: req.signal });
    if (check.status === 200 && check.headers.get("etag") === meta.etag &&
        Number(check.headers.get("content-length")) === meta.size && views.get(clientId) === view) {
      try { return await replay(req, base, view.session, meta, check.headers); } catch { /* refetch */ }
    }
    await discard(cache, base, meta);
  }
  const response = await fetch(req);
  const etag = response.headers.get("etag");
  const size = Number(response.headers.get("content-length"));
  if (response.status !== 200 || !response.body || !etag || !Number.isSafeInteger(size) || size <= 0 || size > 2 ** 31 ||
      response.redirected || response.headers.has("content-encoding") || response.headers.get("cache-control")?.includes("no-store") ||
      req.headers.has("range") || views.get(clientId) !== view || writing.has(base)) return response;
  return save(response, base, view, clientId, { etag, size, id: crypto.randomUUID() });
}

self.addEventListener("fetch", event => {
  const req = event.request;
  const view = views.get(event.clientId);
  if (!view?.session || req.method !== "GET" || req.mode === "navigate" || req.headers.has("authorization") ||
      req.headers.has("if-range") || req.credentials === "omit") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !/^\/uploads\/[\w-]+\.[a-z0-9]+$/i.test(url.pathname)) return;
  event.respondWith(serve(req, view, event.clientId, url.pathname).catch(() => fetch(req)));
});
