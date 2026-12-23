#!/usr/bin/env node
// Zero-dependency Node 22 CLI for pulling/pushing portable .cuestage.zip packages
// Usage:
//   CUESTAGE_URL=https://... CUESTAGE_TOKEN=... node sync.mjs pull <deckId> [out.cuestage.zip]
//   CUESTAGE_URL=https://... CUESTAGE_TOKEN=... node sync.mjs push <file.cuestage.zip> [targetDeckId]

import fs from "node:fs";
import path from "node:path";

const [, , cmd, arg1, arg2] = process.argv;
const baseUrl = (process.env.CUESTAGE_URL || "").trim().replace(/\/+$/, "");
const token = (process.env.CUESTAGE_TOKEN || "").trim();
const login = (process.env.CUESTAGE_LOGIN || "").trim();

function usage() {
  console.error(
    [
      "CoreStudio Sync CLI",
      "Переменные окружения: CUESTAGE_URL, CUESTAGE_TOKEN (или CUESTAGE_LOGIN для локального режима)",
      "Команды:",
      "  node sync.mjs pull <deckId> [out.cuestage.zip]",
      "  node sync.mjs push <file.cuestage.zip> [targetDeckId]"
    ].join("\n")
  );
  process.exit(1);
}

if (!cmd || !arg1 || !baseUrl) usage();

// Same rule as apps/mcp/src/apiClient.ts: a personal key never travels unencrypted.
if (token) {
  const url = URL.canParse(baseUrl) ? new URL(baseUrl) : undefined;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url?.hostname);
  if (!url || url.username || url.password || url.search || url.hash ||
      url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    console.error("CUESTAGE_URL должен использовать HTTPS или локальный HTTP. Запрос не отправлен.");
    process.exit(1);
  }
}

const authHeaders = {};
if (token) authHeaders.Authorization = `Bearer ${token}`;
else if (login) authHeaders["x-user-login"] = login;

if (cmd === "pull") {
  const deckId = arg1.trim();
  const outPath = path.resolve(arg2 || `${deckId}.cuestage.zip`);
  const res = await fetch(`${baseUrl}/api/studio/decks/${encodeURIComponent(deckId)}/package`, {
    headers: authHeaders
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    console.error(`Ошибка pull (${res.status}): ${msg}`);
    process.exit(1);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  try {
    fs.writeFileSync(outPath, buf, { flag: "wx" });
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    console.error(`Файл уже есть и не изменён: ${outPath}\nЕсли правки в нём нужны, укажите другое имя: pull ${deckId} <новый файл>. Если не нужны, удалите файл и повторите команду.`);
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, action: "pull", deckId, file: outPath, bytes: buf.length }));
} else if (cmd === "push") {
  const filePath = path.resolve(arg1);
  if (!fs.existsSync(filePath)) {
    console.error(`Файл не найден: ${filePath}`);
    process.exit(1);
  }
  const form = new FormData();
  const bytes = fs.readFileSync(filePath);
  form.append("file", new Blob([bytes], { type: "application/zip" }), path.basename(filePath));
  if (arg2) form.append("targetDeckId", arg2.trim());

  const res = await fetch(`${baseUrl}/api/studio/decks/import-package`, {
    method: "POST",
    headers: authHeaders,
    body: form
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`Ошибка push (${res.status}): ${text}`);
    process.exit(1);
  }
  const json = JSON.parse(text);
  console.log(
    JSON.stringify({
      ok: true,
      action: "push",
      deckId: json.deck?.id,
      updated: Boolean(json.updated),
      version: json.version,
      importedMedia: json.importedMedia ?? 0,
      url: json.deck?.id ? `${baseUrl}/studio/${json.deck.id}` : undefined
    })
  );
} else {
  usage();
}
