// Optional acceptance test. Requires installed codex / claude CLIs but no accounts or AI requests.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, rm, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import JSZip from "jszip";
import { startPresentationServer } from "../apps/server/dist/index.js";

const clients = process.argv.slice(2);
if (!clients.length) clients.push("codex", "claude");
assert(clients.every(name => ["codex", "claude"].includes(name)));
const run = promisify(execFile);
const dir = await mkdtemp(join(tmpdir(), "cue-agent-test-"));
const token = () => randomBytes(32).toString("base64url");
const bootstrapToken = token();
let server;
delete process.env.PUBLIC_URL;
try {
  server = await startPresentationServer({
    port: 0, host: "127.0.0.1", dbPath: join(dir, "test.sqlite"),
    uploadsDir: join(dir, "uploads"), teamMode: true, bootstrapToken
  });
  const url = "http://127.0.0.1:" + server.app.server.address().port;
  let cookie = "";
  async function post(path, body = {}) {
    const res = await fetch(url + path, {
      method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    assert.equal(res.status, 200, path);
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return res.json();
  }
  const path = url + "/api/team/agent.zip";
  assert.equal((await fetch(path)).status, 401);
  await post("/api/auth/bootstrap", {token:bootstrapToken,login:"test",displayName:"Тест",password:token()});
  assert.equal((await fetch(path, {headers:{cookie}})).status, 403);
  for (const step of [1,2,3]) await post("/api/onboarding/progress", { step });
  const archive = await fetch(path, {headers:{cookie}});
  assert.equal(archive.status, 200);
  const zip = await JSZip.loadAsync(await archive.arrayBuffer());
  const bundle = join(dir, "Архив CueStage");
  await mkdir(bundle);
  for (const [entryPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const outPath = join(bundle, entryPath);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, await entry.async("nodebuffer"));
  }
  for (const client of clients) {
    const home = join(dir, "home " + client);
    const env = {
      PATH: process.env.PATH, HOME: home, LANG: "en_US.UTF-8", PYTHONUTF8:"1",
      XDG_CONFIG_HOME: join(home, ".config"), CODEX_HOME: join(home, ".codex"),
      CLAUDE_CONFIG_DIR: join(home, ".claude"), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1",
      DISABLE_AUTOUPDATER:"1", DISABLE_TELEMETRY:"1", NO_COLOR:"1"
    };
    await mkdir(env.CODEX_HOME, {recursive:true});
    await mkdir(env.CLAUDE_CONFIG_DIR, {recursive:true});
    const config = join(home, ".cuestage", client, "profile.json");
    const skill = join(home, client === "codex" ? ".agents" : ".claude", "skills", "cuestage", "SKILL.md");
    async function install(args, key = "", ok = true) {
      let result;
      try {
        result = await run("python3", ["install.py","--client",client,...args], {
          env: { ...env, CUESTAGE_TOKEN: key }, cwd: bundle, timeout: 75000
        });
      } catch (e) { result = e; }
      const output = result.stdout + result.stderr;
      if (key) assert(!output.includes(key), "Installer must not log access tokens");
      assert.equal(!result.code, ok, client + " " + args[0] + " " + output.slice(-360));
      if (ok) assert.match(output, /Studio ответила через MCP/);
      return output;
    }
    const key = (await post("/api/auth/mcp-token")).token;
    await install(["--url","http://invalid.example"],key,false);
    await install(["--url",url],token(),false);
    assert(!existsSync(config) && !existsSync(skill));
    await install(["--url",url],key);
    assert.equal((await stat(config)).mode & 0o777,0o600);
    assert((await readFile(skill, "utf8")).includes("CoreStudio"));
    const registered = await run(client, ["mcp","get","cuestage"], {env,cwd:home,timeout:25000});
    assert(registered.stdout.includes("launch.mjs") && !registered.stdout.includes(key));
    await install(["--url",url], key, false);
    await install(["--check"]);
    const rotated = (await post("/api/auth/mcp-token")).token;
    await install(["--check"], "", false);
    await install(["--renew"], token(), false);
    assert(JSON.parse(await readFile(config)).token === key);
    // --renew from a newer kit replaces the installed client as well as the key.
    const installed = join(home, ".cuestage", client);
    for (const file of ["server.mjs", "launch.mjs"]) {
      await writeFile(join(installed, file), await readFile(join(installed, file), "utf8") + "\n// old kit\n");
    }
    await install(["--renew"], rotated);
    for (const file of ["server.mjs", "launch.mjs"]) {
      assert.deepEqual(await readFile(join(installed, file)), await readFile(join(bundle, file)), file);
    }
    assert.equal(JSON.parse(await readFile(config)).token, rotated);
    assert.equal((await stat(config)).mode & 0o777, 0o600);
    await install(["--check"]);
    // The server was removed in the client but its folder stayed: the message names the folder to delete.
    await run(client, ["mcp", "remove", "cuestage"], { env, cwd: home, timeout: 25000 });
    assert((await install(["--url", url], rotated, false)).includes(installed));
    assert(existsSync(config));
    await rm(installed, { recursive: true });
    await install(["--url", url], rotated);
    console.log("PASS", client, "personal install, MCP catalog, expired token, renewal, update, reinstall");
  }
} finally {
  await server?.close();
  await rm(dir, {recursive:true, force:true});
}
