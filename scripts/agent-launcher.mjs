// The client stores only the command and the absolute path to this launcher.
import { readFileSync, lstatSync } from "node:fs";

const file = new URL("./profile.json", import.meta.url);
const stat = lstatSync(file);
if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
  throw new Error("Проверьте владельца файла profile.json и установите права 600.");
}
const { url, token } = JSON.parse(readFileSync(file, "utf8"));
if (!url || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("Повторите настройку CoreStudio.");
process.env.CUESTAGE_URL = url;
process.env.CUESTAGE_TOKEN = token;
await import("./server.mjs");
