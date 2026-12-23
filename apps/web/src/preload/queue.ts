import type { PreloadProgress } from "@annual/shared";
import type { Asset } from "./manifest";
import { mediaCacheActive, openMediaCache } from "./cache";

export interface Report extends PreloadProgress {
  bytes: number;
  failures: Asset[];
  cached: boolean;
  remaining?: number;
}

type Job = { asset: Asset; state: "queued" | "busy" | "loaded" | "failed"; bytes: number; attempts: number; request?: AbortController };
const near = (asset: Asset, index: number) => asset.slides.some(i => i >= index - 2 && i <= index + 4);
function priority({asset}: Job, index: number) {
  if (!asset.slides.length || asset.slides.includes(index)) return 0;
  if (near(asset, index)) return 1;
  return asset.kind === "image" || asset.kind === "font" ? 2 : 3;
}

// Keep only a sliding window of decoded resources. Never buffer a complete movie in JS.
export class MediaQueue {
  private jobs = new Map<string, Job>();
  private pending: Job[] = [];
  private images = new Map<string, HTMLImageElement>();
  private videos = new Map<string, HTMLVideoElement>();
  private index = 0;
  private active = 0;
  private started = false;
  private stopped = false;
  private release?: () => void;
  private remaining?: number;
  private timer?: number;
  constructor(scope: string, private publish: (r: Report) => void) {
    void openMediaCache(scope).catch(() => undefined).then(release => {
      if (this.stopped) return release?.();
      this.release = release;
      this.started = true;
      this.pump();
    });
    void navigator.storage?.estimate?.().then(({quota, usage}) => {
      if (quota != null && usage != null) this.remaining = quota - usage;
      this.report();
    }).catch(() => {});
  }
  update(assets: Asset[], index: number) {
    const next = new Map<string, Job>();
    for (const asset of assets) {
      const existing = this.jobs.get(asset.url);
      if (existing && existing.asset.kind === asset.kind) {
        existing.asset = asset;
        next.set(asset.url, existing);
      } else next.set(asset.url, {asset, state: "queued", bytes: 0, attempts: 0});
    }
    for (const [url, job] of this.jobs) if (next.get(url) !== job) job.request?.abort();
    this.jobs = next;
    this.move(index);
    this.report();
  }
  move(index: number) {
    this.index = index;
    this.pending = [...this.jobs.values()].filter(j => j.state === "queued")
      .sort((a,b) => priority(b,index) - priority(a,index) || b.attempts - a.attempts);
    this.warm();
    this.pump();
  }
  retry() {
    for (const job of this.jobs.values()) if (job.state === "failed") {
      job.attempts = 0;
      job.state = "queued";
    }
    this.move(this.index);
  }
  dispose() {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const job of this.jobs.values()) job.request?.abort();
    this.jobs.clear();
    this.warm();
    this.release?.();
  }
  private warm() {
    const desired = [...this.jobs.values()].filter(j => j.state === "loaded" && near(j.asset, this.index))
      .sort((a,b) => priority(a,this.index) - priority(b,this.index));
    const urls = (kind: Asset["kind"], max: number) => new Set(desired.filter(j => j.asset.kind === kind).slice(0,max).map(j => j.asset.url));
    const pictures = urls("image", 24);
    const clips = urls("video", 2);
    for (const [url] of this.images) if (!pictures.has(url)) this.images.delete(url);
    for (const [url, video] of this.videos) if (!clips.has(url)) {
      video.removeAttribute("src"); video.load(); this.videos.delete(url);
    }
    for (const url of pictures) if (!this.images.has(url)) {
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.src = url;
      this.images.set(url, img);
      void img.decode().catch(() => {});
    }
    for (const url of clips) if (!this.videos.has(url)) {
      const clip = document.createElement("video");
      clip.preload = "auto";
      clip.muted = true;
      clip.playsInline = true;
      clip.src = url;
      this.videos.set(url, clip);
    }
  }
  private report() {
    if (this.stopped || this.timer !== undefined) return;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      let loaded = 0, bytes = 0;
      const failures: Asset[] = [];
      for (const job of this.jobs.values()) {
        bytes += job.bytes;
        if (job.state === "loaded") loaded++;
        if (job.state === "failed") failures.push(job.asset);
      }
      this.publish({total: this.jobs.size, loaded, bytes, failed: failures.length, failures,
        remaining: this.remaining, cached: mediaCacheActive()});
    }, 100);
  }
  private pump() {
    if (this.stopped || !this.started) return;
    while (this.active < 4 && this.pending.length) {
      const job = this.pending.pop()!;
      job.state = "busy";
      job.bytes = 0;
      job.attempts++;
      this.active++;
      void this.load(job).then(() => {
        job.state = "loaded";
        if (!this.stopped && near(job.asset,this.index)) this.warm();
      }).catch(() => {
        job.bytes = 0;
        job.state = job.attempts < 2 ? "queued" : "failed";
        if (job.state === "queued" && this.jobs.get(job.asset.url) === job) this.pending.unshift(job);
      }).finally(() => {
        this.active--;
        this.pump();
      });
    }
    this.report();
  }
  private async load(job: Job) {
    const {url, kind, family} = job.asset;
    const controller = job.request = new AbortController();
    const {signal} = controller;
    let timer: number;
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => controller.abort(), 45000);
    };
    reset();
    const cancelled = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), {once:true}));
    // Fetch and stream reads also listen directly to the signal, before the first race.
    void cancelled.catch(() => {});
    try {
      if (kind === "font" && family) {
        const weight = url.match(/-(\d+)\.woff/)?.[1] ?? "400";
        const faces = await Promise.race([document.fonts.load(`${weight} 16px "${family}"`), cancelled]);
        if (!faces.length) throw Error("Missing font");
      } else if (kind === "image" && new URL(url, location.href).origin !== location.origin) {
        const img = new Image();
        img.referrerPolicy = "no-referrer";
        signal.addEventListener("abort", () => img.removeAttribute("src"), {once:true});
        img.src = url;
        await Promise.race([img.decode(), cancelled]);
        if (near(job.asset,this.index) && this.images.size < 24) this.images.set(url, img);
      } else {
        const response = await fetch(url, {signal, referrerPolicy:"no-referrer"});
        if (!response.ok || !response.body || response.headers.get("content-type")?.includes("text/html")) throw Error("Unavailable media");
        if (kind === "image") {
          const blob = await response.blob();
          job.bytes = blob.size;
          const img = new Image();
          img.src = URL.createObjectURL(blob);
          try { await Promise.race([img.decode(), cancelled]); }
          finally { URL.revokeObjectURL(img.src); }
        } else {
          const reader = response.body.getReader();
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            reset();
            job.bytes += part.value.byteLength;
            this.report();
          }
        }
        if (!job.bytes) throw Error("Empty media");
        if (kind === "video" || kind === "audio") {
          const media = document.createElement(kind);
          media.muted = true;
          media.preload = "metadata";
          try {
            await Promise.race([cancelled, new Promise<void>((resolve,reject) => {
              media.onloadedmetadata = () => media instanceof HTMLVideoElement && !media.videoWidth ? reject(Error("Missing video track")) : resolve();
              media.onerror = () => reject(Error("Unsupported media"));
              media.src = url;
            })]);
          } finally {
            media.onloadedmetadata = media.onerror = null;
            media.removeAttribute("src");
            media.load();
          }
        }
      }
      if (!job.bytes) {
        const entries = performance.getEntriesByName(new URL(url, location.href).href, "resource");
        job.bytes = (entries.at(-1) as PerformanceResourceTiming | undefined)?.encodedBodySize || 0;
      }
    } finally {
      clearTimeout(timer!);
      job.request = undefined;
    }
  }
}
