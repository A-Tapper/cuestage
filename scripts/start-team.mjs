import { randomBytes } from "node:crypto";
import { chmod, mkdir, writeFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Personal loopback demo. Production hosts provide a separate DB and their own deployment configuration.
const root = fileURLToPath(new URL("../", import.meta.url));
const state = path.resolve(process.env.CUESTAGE_DEMO_DIR || path.join(root, "data/team-demo"));
const port = Number(process.env.PORT || 3010);
const url = "http://127.0.0.1:" + port;
const token = randomBytes(32).toString("base64url");
await mkdir(state, { recursive: true, mode: 0o700 });
process.env.CUESTAGE_WEB_DIR = path.join(root, "apps/web/team-dist");
await access(path.join(process.env.CUESTAGE_WEB_DIR, "index.html"));
const { startPresentationServer } = await import("../apps/server/dist/index.js");
process.env.PUBLIC_URL = url;
const server = await startPresentationServer({
  dbPath: path.join(state, "team.sqlite"),
  uploadsDir: path.join(state, "uploads"),
  port,
  host: "127.0.0.1",
  teamMode: true,
  bootstrapToken: token,
  directorPin: randomBytes(24).toString("hex"),
});
const session = await (await fetch(url + "/api/auth/session")).json();
const link = path.join(state, "Open CueStage.html");
const href = session.bootstrapAvailable ? url + "/#bootstrap=" + token : url;
await writeFile(
  link,
  '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>CoreStudio</title><a href="' +
    href +
    '">Открыть CoreStudio</a><script>location.replace(' +
    JSON.stringify(href) +
    ")</script></html>",
  { mode: 0o600 },
);
await chmod(link, 0o600);
console.log("CoreStudio", url, "\nВход с этого компьютера", link);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
