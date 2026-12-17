import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// This branch is public. Clean checkouts use original sample illustrations.
// Never merge the private asset directory into a public demo build.
const localArt = fileURLToPath(new URL("./public", import.meta.url));
const sample = process.env.CUESTAGE_SAMPLE_ART === "1" || !existsSync(join(localArt, "brand/fonts/t-sans-700.woff2"));
const publicDir = sample ? mkdtempSync(join(tmpdir(), "cuestage-sample-")) : localArt;
if (sample) {
  process.once("exit", () => rmSync(publicDir, {recursive:true, force:true}));
  execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/sample-art.mjs", import.meta.url)), publicDir]);
}

export default defineConfig({
  publicDir,
  define: { __CUE_SAMPLE_ART__: JSON.stringify(sample) },
  plugins: [react(), tailwindcss(), sample && {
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
