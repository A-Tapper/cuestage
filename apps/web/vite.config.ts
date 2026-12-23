import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

import { cpSync, existsSync, readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

// This branch is public. Clean checkouts use original sample illustrations.
// Never merge the private asset directory into a public demo build.
const localArt = fileURLToPath(new URL("./public", import.meta.url));
function prepareArt(sample: boolean) {
  // Older private kits may lack some of the new illustrations. Keep their
  // available files, and use a neutral SVG only for the missing artwork.
  const publicDir = mkdtempSync(join(tmpdir(), "cuestage-art-"));
  process.once("exit", () => rmSync(publicDir, {recursive:true, force:true}));
  execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/sample-art.mjs", import.meta.url)), publicDir]);
  cpSync(join(localArt, "cue-media-sw.js"), join(publicDir, "cue-media-sw.js"));
  const localKeys: string[] = [];
  if (!sample) {
    cpSync(localArt, publicDir, { recursive:true });
    for (const file of readdirSync(join(localArt, "brand"), { recursive:true })) {
      if (typeof file === "string" && !file.startsWith("originals" + sep) && /\.(png|webp)$/.test(file)) {
        localKeys.push(file.split(sep).join("/").replace(/\.\w+$/, ""));
      }
    }
  }

  const masters = join(publicDir,"brand/originals");
  const installed = existsSync(join(masters, "catalog.json")) && existsSync(join(masters, "masters.css"));
  // A CSS file has no deck identity. Bind the small icon masks on the actual slide
  // so the projector can resolve them from the authorized socket payload.
  const masks = new Map<string, Set<string>>();
  const masterCss = installed ? readFileSync(join(masters, "masters.css"),"utf8").replace(
    /(\.ho-orig-([a-z]+)[^{}]*\{[^{}]*?)url\("\/brand\/originals\/([a-f0-9]+)\.png"\)/g,
    (_, rule, pack, key) => {
      const keys = masks.get(pack) ?? new Set<string>();
      masks.set(pack, keys.add(key));
      return rule + "var(--cue-icon-" + key + ")";
    }
  ) : "";
  if (masks.size) {
    // This is the disposable build directory. The source kit stays untouched.
    const file = join(masters, "catalog.json");
    const catalog = JSON.parse(readFileSync(file, "utf8"));
    for (const id of Object.keys(catalog)) {
      const pack = /^J\d+$/.test(id) ? "juicy" : /^B\d+$/.test(id) ? "brand" : "bets";
      catalog[id].masks = [...(masks.get(pack) ?? [])];
    }
    writeFileSync(file, JSON.stringify(catalog));
  }
  return { publicDir, masterCss, installed, localKeys };
}

export default defineConfig(({ command, mode }) => {
  const internal = command === "serve" || mode === "team" || mode === "offline";
  const sample = !internal || process.env.CUESTAGE_SAMPLE_ART === "1" || !existsSync(join(localArt, "brand/fonts/t-sans-700.woff2"));
  const { publicDir, masterCss, installed, localKeys } = prepareArt(sample);
  return {
    publicDir,
    define: {
      __CUE_HAS_MASTERS__: JSON.stringify(installed),
      __CUE_SAMPLE_ART__: JSON.stringify(sample),
      __CUE_LOCAL_KEYS__: JSON.stringify(localKeys),
    },
    plugins: [react(), tailwindcss(), {
      name: "cuestage-originals",
      enforce: "pre",
      transform(code,id) {
        if (masterCss && id.endsWith("/handoff/original.css")) return masterCss + "\n" + code;
      }
    }, sample && {
      name: "cuestage-sample-fonts",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/handoff/handoff.css")) return code.replace(/@font-face\s*\{[^}]*\/brand\/fonts\/[^}]*\}/g, "");
      },
    }],
    // Prevent the first lazy export from triggering a dev-server dependency reload.
    optimizeDeps: {
      entries: ["index.html", "offline.html", "src/exports/exportPresentation.ts"],
      include: ["jspdf", "pptxgenjs"],
    },
    server: {
      port: 5173,
      host: "127.0.0.1",
      proxy: {
        "/api": {
          target: "http://localhost:3001",
          changeOrigin: true
        },
        "/uploads": {
          target: "http://localhost:3001",
          changeOrigin: true
        },
        "/socket.io": {
          target: "http://localhost:3001",
          ws: true,
          changeOrigin: true
        }
      }
    }
  };
});
