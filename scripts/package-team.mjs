import { build } from "vite";
import { build as bundle } from "esbuild";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtemp, readFile, readdir, mkdir, rm, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { deepStrictEqual } from "node:assert/strict";
import { DESIGN_PACKS, ORIGINAL_BINDINGS, ORIGINAL_LAYOUTS } from "@annual/shared";
const root = fileURLToPath(new URL("../", import.meta.url));
const work = await mkdtemp(path.join(tmpdir(), "cue-package-"));
const web = path.join(root, "apps/web");
const data = path.join(root, "data");
await mkdir(data, { recursive: true });

async function collect(folder, zip) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "__pycache__") continue;
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) await collect(file, zip.folder(entry.name));
    else if (entry.isFile())
      zip.file(entry.name === "offline.html" ? "index.html" : entry.name, await readFile(file));
  }
}
async function save(zip, name) {
  const content = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  await writeFile(path.join(data, name), content);
  console.log(name, content.length);
}
try {
  // Reject stale reference files before either installer reaches the team.
  const refs = path.join(root, "skills/cuestage/references");
  const bindings = JSON.parse(await readFile(path.join(refs, "original-bindings.json"), "utf8"));
  const guide = await readFile(path.join(refs, "original-layouts.md"), "utf8");
  deepStrictEqual(
    bindings,
    Object.fromEntries(Object.entries(ORIGINAL_BINDINGS).map(([id, { keys, steps }]) => [id, { keys, steps }])),
    "Обновите original-bindings.json перед упаковкой навыка",
  );
  deepStrictEqual(
    Array.from(guide.matchAll(/^\| `([^`]+)` · /gm), match => match[1]).sort(),
    ORIGINAL_LAYOUTS.map(layout => layout.id).sort(),
    "Сверьте указатель навыка с каталогом макетов",
  );
  const skill = new JSZip();
  await collect(path.join(root, "skills/cuestage"), skill.folder("cuestage"));
  skill.file("install.py", await readFile(path.join(root, "scripts/install-skill.py")));
  await save(skill, "cuestage-skill.zip");
  const mcp = new JSZip();
  const bundled = await bundle({
    entryPoints: { server: path.join(root, "apps/mcp/src/index.ts"), check: path.join(root, "scripts/check-agent.mjs") },
    outdir: work,
    outExtension: { ".js": ".mjs" },
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    write: false,
    banner: {
      js: 'import {createRequire as _createRequire} from "node:module";const require=_createRequire(import.meta.url);',
    },
    legalComments: "eof",
  });
  const agent = new JSZip();
  await collect(path.join(root, "skills/cuestage"), agent.folder("cuestage"));
  agent.file("install.py", await readFile(path.join(root, "scripts/install-agent.py")));
  agent.file("launch.mjs", await readFile(path.join(root, "scripts/agent-launcher.mjs")));
  agent.file("sync.mjs", await readFile(path.join(root, "scripts/cuestage-sync.mjs")));
  for (const file of bundled.outputFiles) {
    agent.file(path.basename(file.path), file.contents);
    if (path.basename(file.path) === "server.mjs") mcp.file("server.mjs", file.contents);
  }
  await save(agent, "cuestage-agent.zip");
  mcp.file(
    "README.txt",
    [
      "CoreStudio MCP · локальный процесс для личного агента",
      "Node.js 22 или новее. В настройках агента укажите транспорт stdio, команду node и абсолютный путь к server.mjs в аргументах.",
      "В окружении процесса задайте CUESTAGE_URL (адрес вашей Studio) и CUESTAGE_TOKEN (личный ключ из раздела Агент).",
      "Проверьте подключение через cuestage_get_style_packs. Для подбора макета используйте cuestage_find_layouts. Храните ключ вне репозиториев и переписки.",
      "Загрузка черновика и старт эфира требуют отдельных поручений.",
      "Двусторонний перенос .cuestage.zip: node sync.mjs pull <deckId> и node sync.mjs push <file.cuestage.zip> [targetDeckId] (в комплекте cuestage-agent.zip).",
    ].join("\n"),
  );
  await save(mcp, "cuestage-mcp.zip");
  const kit = new JSZip();
  await build({
    root: web,
    mode: "offline",
    build: { outDir: work, emptyOutDir: true, rollupOptions: { input: path.join(web, "offline.html") } },
  });
  await collect(work, kit.folder("editor"));
  kit.file("start.py", await readFile(path.join(root, "scripts/local-preview.py")));
  kit.file(
    "catalog.json",
    JSON.stringify(
      { packs: DESIGN_PACKS, enabledPackIds: DESIGN_PACKS.map((p) => p.id), presets: [] },
      null,
      2,
    ),
  );
  kit.file(
    "README.txt",
    [
      "CoreStudio Local · комплект для внутреннего использования",
      "Распакуйте архив. В этой папке запустите python3 start.py",
      "Для просмотра черновика агента запустите python3 start.py /путь/к/файлу.cue.json",
      "Если порт занят, добавьте --port 4108. Остановка — Ctrl+C.",
      "Сервер доступен только на этом компьютере. Не передавайте ссылку на ваш черновик.",
      "Правки хранятся в этом браузере. Скачайте проект для следующего раунда работы с агентом.",
      "Для переноса в онлайн Studio со всеми картинками и видео используйте пакет .cuestage.zip (Экспорт -> Пакет) или sync.mjs pull/push.",
      "В комплекте есть фирменная графика и шрифты. Не публикуйте комплект и его содержимое.",
    ].join("\n"),
  );
  await save(kit, "cuestage-brand.zip");
} finally {
  await rm(work, { recursive: true, force: true });
}
