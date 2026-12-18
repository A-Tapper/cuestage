import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

import { cpSync, existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

// This branch is public. Clean checkouts use original sample illustrations.
// Never merge the private asset directory into a public demo build.
const localArt = fileURLToPath(new URL("./public", import.meta.url));
const sample = process.env.CUESTAGE_SAMPLE_ART === "1" || !existsSync(join(localArt, "brand/fonts/t-sans-700.woff2"));
// Older private kits may lack some of the new illustrations. Keep their
// available files, and use a neutral SVG only for the missing artwork.
const publicDir = mkdtempSync(join(tmpdir(), "cuestage-art-"));
process.once("exit", () => rmSync(publicDir, {recursive:true, force:true}));
execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/sample-art.mjs", import.meta.url)), publicDir]);
const localKeys: string[] = [];
if (!sample) {
  cpSync(localArt, publicDir, { recursive:true });
  for (const file of readdirSync(join(localArt, "brand"), { recursive:true })) {
    if (typeof file === "string" && /\.(png|webp)$/.test(file)) {
      localKeys.push(file.split(sep).join("/").replace(/\.\w+$/, ""));
    }
  }
}

const masters = join(publicDir,"brand/originals");
const installed = existsSync(join(masters, "catalog.json")) && existsSync(join(masters, "masters.css"));
const masterCss = installed ? readFileSync(join(masters, "masters.css"),"utf8") : "";
export default defineConfig({
  publicDir,
  define: {
    __CUE_MASTERS__: installed ? readFileSync(join(masters, "catalog.json"), "utf8") : "{}",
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
    host: true,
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
});
