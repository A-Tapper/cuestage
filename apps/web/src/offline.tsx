import { readOriginals, replaceOriginals } from "./handoff/originals";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { z } from "zod";
import { DESIGN_IDS, DESIGN_LAYOUTS } from "@annual/shared";
import LocalEditor from "./local/LocalEditor";
import { TeamContext, defaults, type Catalog, type Preset } from "./team/api";
import "./index.css";

const archive = z.object({
  packs: z.array(z.object({
    id: z.string(),
    name: z.string().optional(),
    description: z.string().optional(),
    version: z.string().optional(),
    updatedAt: z.string().optional(),
  })),
  enabledPackIds: z.array(z.string()).optional(),
  presets: z.array(z.unknown()).default([]),
});
const preset = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  packId: z.enum(DESIGN_IDS),
  layout: z.enum(DESIGN_LAYOUTS),
  shared: z.boolean().optional(),
  packVersion: z.string().optional(),
});

async function readCatalog(): Promise<Catalog> {
  const response = await fetch("/catalog.json", { cache: "no-store", mode: "same-origin", headers: { Accept: "application/json" } });
  if (response.status === 404) return defaults;
  if (!response.ok) throw new Error("Не удалось прочитать каталог");
  const metadata = archive.parse(await response.json());
  // Keep built-in renderers and names for drafts whose style is no longer offered.
  const packs = defaults.packs.map(pack => {
    const info = metadata.packs.find(item => item.id === pack.id);
    return { ...pack, ...info, id: pack.id };
  });
  const offered = metadata.packs.map(p => p.id);
  // Older archives only include packs. An explicit empty list disables all packs.
  const enabledPackIds = defaults.enabledPackIds.filter(id =>
    offered.includes(id) && (metadata.enabledPackIds ?? offered).includes(id)
  );
  const presets: Preset[] = [];
  for (const item of metadata.presets) {
    const parsed = preset.safeParse(item);
    if (parsed.success && enabledPackIds.includes(parsed.data.packId)) presets.push(parsed.data);
  }
  return { packs, enabledPackIds, presets };
}

async function start() {
  // Load before mounting LocalEditor so its first draft uses an enabled pack.
  const catalog = await Promise.all([readCatalog(), readOriginals("offline")]).then(([packs, originals]) => {
    replaceOriginals(originals, "offline");
    return packs;
  }).catch(() => null);
  const noop = async () => {};
  const offline = {
    user: null, teamMode: false, refresh: noop, reloadCatalog: noop, logout: noop,
    catalog: catalog ?? { ...defaults, enabledPackIds: [] },
  };
  createRoot(document.getElementById("root")!).render(
    <TeamContext.Provider value={offline}>
      {!catalog && <p role="alert">Не удалось открыть каталог стилей. Проверьте catalog.json в папке комплекта.</p>}
      <BrowserRouter><LocalEditor /></BrowserRouter>
    </TeamContext.Provider>
  );
}

void start();
