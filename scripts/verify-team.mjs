import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { request } from "node:http";
import { mkdtemp, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { DatabaseSync } from "node:sqlite";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { io } from "socket.io-client";
import { startPresentationServer } from "../apps/server/dist/index.js";

const dir = await mkdtemp(path.join(tmpdir(), "cuestage-team-test-"));
const opts = {
  port: 0,
  host: "127.0.0.1",
  dbPath: path.join(dir, "team.sqlite"),
  uploadsDir: path.join(dir, "uploads"),
  teamMode: true,
  bootstrapToken: randomBytes(32).toString("base64url"),
};
delete process.env.PUBLIC_URL;

const sockets = [];
let server;
let mcp;
let base;

function openSocket(auth, headers = {}) {
  const socket = io(base, {
    auth,
    extraHeaders: headers,
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  return socket;
}

async function api(route, status, { cookie, bearer, method = "GET", body, headers = {} } = {}) {
  const result = await fetch(base + route, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(result.status, status, `${method} ${route}`);
  return { data: await result.json(), cookie: result.headers.get("set-cookie") };
}

async function post(route, status, body = {}, opts = {}) {
  return api(route, status, { ...opts, method: "POST", body });
}

const project = {
  format: "cuestage-local-1",
  title: "Демонстрация команды",
  design: "brand",
  theme: "aurora-gold",
  slides: [
    {
      id: "test-cover",
      kind: "story",
      title: "Проверка оформления",
      notes: "Внутренние заметки",
      comment: "Личный комментарий",
      body: "Один короткий вывод",
      items: [],
      designLayout: "cover",
    },
    {id:"quiz",kind:"question",title:"На сколько выросла конверсия?",choices:["На 5 п. п.","На 25 п. п."],correct:0,notes:"",comment:""},
    {id:"poll",kind:"question",title:"Как вам формат?",choices:["Удобно","Есть вопросы"],correct:null,notes:"",comment:""},
  ],
};
const password = randomBytes(24).toString("base64url");

function waitEvent(client,event,test=()=>true) {
  return new Promise((resolve,reject)=>{
    function listener(value){
      if(!test(value)) return;
      cleanup();
      resolve(value);
    }
    function cleanup(){clearTimeout(timeout); client.off(event,listener)}
    const timeout=setTimeout(()=>{cleanup(); reject(new Error("Timeout waiting for "+event+" "+test.toString()))},4000);
    client.on(event,listener);
  });
}

async function verifyMedia(memberAuth, adminAuth) {
  const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const upload = auth => post("/api/uploads", 200, {
    filename: "test.png", mimeType: "image/png", dataBase64: image
  }, auth).then(r => r.data.url);
  const zip = new JSZip();
  zip.file("ppt/presentation.xml", '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');
  zip.file("ppt/slides/slide1.xml", '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:pic><p:nvPicPr><p:cNvPr id="1" name="Picture"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId1"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000000" cy="1000000"/></a:xfrm></p:spPr></p:pic></p:spTree></p:cSld></p:sld>');
  zip.file("ppt/slides/_rels/slide1.xml.rels", '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\r\n<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image.png"/></Relationships>');
  zip.file("ppt/media/image.png", Buffer.from(image, "base64"));
  const pptx = await post("/api/studio/import-pptx/preview", 200, {
    filename: "preview.pptx", dataBase64: await zip.generateAsync({ type: "base64" })
  }, memberAuth);
  const importedMedia = pptx.data.slides[0].canvasSlide.data.elements.find(el => el.imageUrl)?.imageUrl;
  assert.ok(importedMedia, "PPTX preview must include extracted image");
  const media = await upload(memberAuth);
  const get = async (url, status, auth = {}, method = "GET", headers = {}) => {
    const response = await fetch(base + url, {
      method, headers: { ...(auth.cookie ? { Cookie: auth.cookie } : {}), ...headers }
    });
    assert.equal(response.status, status, `${method} ${url}`);
    const cc = response.headers.get("cache-control") ?? "";
    if (status === 404) {
      assert.match(cc, /no-store/);
    } else if (status === 200 || status === 206) {
      assert.match(cc, /private/);
      assert.match(cc, /no-cache/);
      assert.ok(response.headers.get("etag"), `ETag expected on ${method} ${url}`);
    }
    await response.arrayBuffer();
    return response;
  };
  await get(importedMedia, 200, memberAuth);
  await get(importedMedia, 404, adminAuth);
  await get(importedMedia, 404);

  const capabilities = (await api("/api/studio/capabilities", 200, memberAuth)).data;
  if (capabilities.pdfAvailable) {
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>",
      "<< /Length 0 >>\nstream\nendstream"
    ];
    let pdf = "%PDF-1.4\n";
    const offsets = ["0000000000 65535 f \n"];
    for (const [index, object] of objects.entries()) {
      offsets.push(String(pdf.length).padStart(10, "0") + " 00000 n \n");
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    }
    const xref = pdf.length;
    pdf += `xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const form = new FormData();
    form.set("file", new Blob([pdf], { type: "application/pdf" }), "preview.pdf");
    const response = await fetch(base + "/api/studio/import-pptx/preview", { method: "POST", headers: { Cookie: memberAuth.cookie }, body: form });
    assert.equal(response.status, 200);
    const preview = await response.json();
    const exactImg = preview.slides[0].exactSlide?.data.backgroundImageUrl ??
      preview.slides[0].canvasSlide.data.elements.find(el => el.imageUrl)?.imageUrl ??
      preview.slides[0].transformSlide.data.imageUrl;
    assert.ok(exactImg, "PDF preview must include rendered image");
    await get(exactImg, 200, memberAuth);
    await get(exactImg, 404);
  }
  await get(media, 404);
  await get(media, 404, adminAuth);
  const headRes = await get(media, 200, memberAuth, "HEAD");
  const etag = headRes.headers.get("etag");
  assert.ok(etag);
  await get(media, 304, memberAuth, "GET", { "If-None-Match": etag });
  await get(media, 404, adminAuth, "GET", { "If-None-Match": etag });
  await get(media, 404, {}, "GET", { "If-None-Match": etag });
  const range = await get(media, 206, memberAuth, "GET", { Range: "bytes=0-3" });
  assert.match(range.headers.get("content-range"), /^bytes 0-3\//);

  // Verify binary multipart upload fast path + conditional caching + revocation
  const mpForm = new FormData();
  mpForm.set("file", new Blob([Buffer.from(image, "base64")], { type: "image/png" }), "binary-fast.png");
  const mpRes = await fetch(base + "/api/uploads", {
    method: "POST",
    headers: { Cookie: memberAuth.cookie },
    body: mpForm
  });
  assert.equal(mpRes.status, 200, "multipart upload must succeed");
  const mpMedia = (await mpRes.json()).url;
  const mpOk = await get(mpMedia, 200, memberAuth);
  await get(mpMedia, 304, memberAuth, "GET", { "If-None-Match": mpOk.headers.get("etag") });
  await get(mpMedia, 404, adminAuth, "GET", { "If-None-Match": mpOk.headers.get("etag") });
  const privateDeck = (await post("/api/studio/decks", 200, { title: "Media owner" }, memberAuth)).data.deck.id;
  const otherDeck = (await post("/api/studio/decks", 200, { title: "Other media" }, adminAuth)).data.deck.id;
  const slide = url => ({ layout: "media", data: { headline: "Image", imageUrl: url } });
  const insert = (id, slide, auth, status = 200) =>
    post(`/api/studio/decks/${id}/slides`, status, { slides: [slide] }, auth);
  await insert(otherDeck, slide(media), adminAuth, 400);
  await insert(otherDeck, { layout: "hero", speakerNotes: media, data: { headline: "Notes" } }, adminAuth);
  await post(`/api/studio/decks/${otherDeck}/broadcast/start`, 200, {}, adminAuth);
  await get(media, 404);
  await get(media, 404, adminAuth);
  await post(`/api/studio/decks/${otherDeck}/broadcast/stop`, 200, {}, adminAuth);
  await insert(privateDeck, slide(media), memberAuth);
  await get(media, 404);
  await get(media, 404, adminAuth);
  const share = sharedWith => api(`/api/studio/decks/${privateDeck}/share`, 200, {
    ...memberAuth, method: "PUT", body: { sharedWith }
  });
  await share(["owner"]);
  await get(media, 200, adminAuth);
  const collaboratorMedia = await upload(adminAuth);
  await insert(privateDeck, slide(collaboratorMedia), adminAuth);
  await get(collaboratorMedia, 200, memberAuth);
  await share([]);
  await get(media, 404, adminAuth);
  await post(`/api/studio/decks/${privateDeck}/broadcast/start`, 200, {}, memberAuth);
  await get(media, 200);
  await get(collaboratorMedia, 200, {}, "HEAD");
  await post(`/api/studio/decks/${privateDeck}/broadcast/stop`, 200, {}, memberAuth);
  await get(media, 404);
  await get(collaboratorMedia, 404);
  console.log("PASS: uploaded media ownership, collaboration, live access, notes isolation and HEAD/Range");
  return { media, privateDeck };
}

async function verifyRoom(openSocket, deckId, director, memberAuth, adminAuth) {
  const quizId="activity-quiz";
  const pollId="activity-poll";
  const auth={role:"audience", deckId,name:"Анна",audienceId:"personal-test-browser"};
  const first=openSocket(auth);
  const access=await waitEvent(first,"session:access");
  assert.equal(access.stageCanControl,false);
  assert.notEqual(access.participantId,auth.audienceId);
  const stage=openSocket({role:"stage",deckId});
  assert.equal((await waitEvent(stage,"session:access")).stageCanControl,false);
  const opened=waitEvent(first,"session:snapshot",s=>s.interactive.quizzes[quizId]?.phase==="open");
  director.emit("quiz:setPhase",{quizId,phase:"open"});
  assert.equal((await opened).broadcastLive,true);
  const choice=waitEvent(first,"audience:choices",c=>c.quizzes[quizId]===0);
  const counted=waitEvent(first,"session:snapshot",s=>s.interactive.quizzes[quizId].totalAnswers===1);
  const reply=await first.timeout(3000).emitWithAck("quiz:answer",{...auth,quizId,optionIndex:0});
  assert.equal(reply.ok,true);
  await choice;
  const beforeReveal=(await counted).interactive;
  assert.equal(beforeReveal.quizzes[quizId].correctIndex,undefined);
  assert.deepEqual(beforeReveal.leaderboard,[]);
  first.disconnect();
  const member=openSocket(auth);
  const restored=await waitEvent(member,"audience:choices");
  assert.equal(restored.quizzes[quizId],0);
  const duplicate=await member.timeout(3000).emitWithAck("quiz:answer",{...auth,quizId,optionIndex:1});
  assert.equal(duplicate.ok,false);
  const reveal=waitEvent(member,"session:snapshot",s=>s.interactive.quizzes[quizId].phase==="revealed");
  director.emit("quiz:setPhase",{quizId,phase:"revealed"});
  const after=(await reveal).interactive;
  assert.equal(after.quizzes[quizId].correctIndex,0);
  assert.equal(after.leaderboard[0].audienceId,access.participantId);
  const poll=waitEvent(member,"session:snapshot",s=>s.interactive.polls[pollId].phase==="open");
  director.emit("poll:setPhase",{pollId,phase:"open"});
  await poll;
  for(const optionIndex of [0,1]){
    const saved=waitEvent(member,"audience:choices",c=>c.polls[pollId]===optionIndex);
    const result=await member.timeout(3000).emitWithAck("poll:vote",{...auth,pollId,optionIndex});
    assert.equal(result.ok,true);
    await saved;
  }
  const question=waitEvent(director,"session:snapshot",s=>s.interactive.qa.length===1);
  const submitted=await member.timeout(3000).emitWithAck("qa:submit",{text:"=1+1, какая база сравнения?",productId:null,author:auth.name,audienceId:auth.audienceId});
  assert.equal(submitted.ok,true);
  const panel=(await question).interactive;
  assert.deepEqual(panel.polls[pollId].counts,[0,1]);
  const questionId=panel.qa[0].id;
  const feature=waitEvent(stage,"session:snapshot",s=>s.interactive.featuredQaId===questionId);
  director.emit("qa:feature",{questionId});
  await feature;
  const hidden=waitEvent(stage,"session:snapshot",s=>!s.interactive.featuredQaId);
  director.emit("qa:hide",{questionId,hidden:true});
  assert.deepEqual((await hidden).interactive.qa,[]);
  const burst = waitEvent(director, "reaction:burst", data => data.emoji === "👏");
  member.emit("reactions:send", { emoji: "👏" });
  await burst;
  const report = `/api/decks/${deckId}/export/`;
  await api(report + "json", 401);
  await api(report + "json", 403, adminAuth);
  const {data} = await api(report + "json", 200, memberAuth);
  assert.equal(data.title, project.title);
  assert.equal(data.deckId, deckId);
  assert.equal(data.reactions.byEmoji["👏"], 1);
  assert.equal(data.reactions.totalSent, 1);
  assert.deepEqual(data.quiz.quizzes[0].counts, [1,0]);
  assert.deepEqual(data.quiz.quizzes[0].options, project.slides[1].choices);
  assert.equal(data.quiz.quizzes[0].correctIndex, 0);
  assert.equal(data.polls[0].options[1].votes, 1);
  assert(data.qa[0].hidden);
  const response = await fetch(base + report + "csv", { headers: { Cookie: memberAuth.cookie } });
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert(csv.includes('"Квиз"') && csv.includes('"Верный ответ"'));
  assert(csv.includes('"Реакция"') && csv.includes("👏"));
  assert(csv.includes("'=1+1, какая база сравнения?"));
  const reset=waitEvent(member,"audience:choices",c=>c.quizzes[quizId]===undefined);
  director.emit("quiz:setPhase",{quizId,phase:"idle"});
  await reset;
  const cleared=waitEvent(member,"audience:choices",c=>c.polls[pollId]===undefined);
  director.emit("poll:setPhase",{pollId,phase:"idle"});
  await cleared;
  member.disconnect();
  stage.disconnect();
}

async function verifyBodies(memberAuth) {
  const big = "x".repeat(2 * 1024 * 1024);
  // The size is announced and the body never finished: an answer proves that the server did not wait for it.
  const announce = (route) => new Promise((resolve, reject) => {
    const req = request(base + route, {
      method: "POST", headers: { "Content-Type": "application/json", "Content-Length": big.length },
      signal: AbortSignal.timeout(5000)
    }, (res) => { resolve(res.statusCode); req.destroy(); });
    req.on("error", reject);
    req.write("{");
  });
  for (const route of ["/api/auth/logout", "/api/auth/mcp-token", "/api/unknown"]) {
    assert.equal(await announce(route), 413, route);
  }
  const id = (await post("/api/studio/decks", 200, { title: "Большая" }, memberAuth)).data.deck.id;
  const route = `/api/studio/decks/${id}`;
  const { deck, version } = (await api(route, 200, memberAuth)).data;
  deck.slides[0].speakerNotes = big;
  const save = { baseVersion: version, deck, dirtySlideIds: [deck.slides[0].id] };
  assert.equal(await announce(route + "/save"), 401, "login is checked before the body");
  await post(route + "/save", 200, save, memberAuth);
  assert.equal((await api(route, 200, memberAuth)).data.deck.slides[0].speakerNotes.length, big.length);

  await api(route + "/meta", 400, { ...memberAuth, method: "PATCH", body: { title: 5 } });
  await api(route + "/share", 400, { ...memberAuth, method: "PUT", body: { sharedWith: [5] } });
  await api(route + "/share", 400, { ...memberAuth, method: "PUT", body: { sharedWith: "owner" } });
  console.log("PASS: body limits, large deck save and input types");
}

async function onboard(cookie) {
  for (const step of [1, 2, 3]) {
    const { data } = await post("/api/onboarding/progress", 200, { step }, { cookie });
    assert.deepEqual(data.user.onboarding.completedSteps, [1, 2, 3].slice(0, step));
  }
}

try {
  server = await startPresentationServer(opts);
  base = `http://127.0.0.1:${server.app.server.address().port}`;
  const browserSession = await api("/api/auth/session", 200);
  assert.deepEqual(browserSession.data, { teamMode: true, user: null, bootstrapAvailable: true });
  const bootstrap = { login: "Owner", displayName: "Владелец", token: opts.bootstrapToken, password };
  await post("/api/auth/bootstrap", 404, bootstrap, { headers: { "X-Forwarded-For": "203.0.113.1" } });
  await post("/api/auth/bootstrap", 403, bootstrap, { headers: { Origin: "https://another.example" } });
  const admin = await post("/api/auth/bootstrap", 200, bootstrap);
  assert.equal(admin.data.user.login, "owner");
  assert.ok(admin.data.enabledPackIds.includes("bets"));
  assert.match(admin.cookie, /HttpOnly/);
  assert.match(admin.cookie, /SameSite=Strict/);
  const adminCookie = admin.cookie.split(";")[0];
  await post("/api/auth/bootstrap", 404, bootstrap);
  await api("/api/admin/users", 403, { cookie: adminCookie });
  await post("/api/onboarding/progress", 409, { step: 3 }, { cookie: adminCookie });
  await onboard(adminCookie);

  const spoofed = { "X-User-Login": "owner", "X-Director-Pin": "1111" };
  await api("/api/studio/decks", 401, { headers: spoofed });
  await api("/api/studio/decks", 403, {
    cookie: adminCookie,
    headers: { Origin: "https://another.example" },
  });
  const legacyStudio = openSocket({ role: "studio", login: "owner" }, spoofed);
  await once(legacyStudio, "connect_error", { signal: AbortSignal.timeout(5000) });

  const memberSpec = { login: "Maker", displayName: "Участник", role: "member" };
  const adminAuth = { cookie: adminCookie };
  const change = (login, body, status = 200, auth = adminAuth) =>
    api("/api/admin/users/" + login, status, { ...auth, method: "PATCH", body });
  await change("owner", {active:false}, 409);
  await change("owner", {role:"member"}, 409);
  await change("owner", {role:"member",active:false}, 400);
  const pending = await post("/api/admin/users", 200, {...memberSpec, login:"pending"}, adminAuth);
  assert.equal((await change("pending", {role:"admin"})).data.user.inviteExpiresAt, null);
  await post("/api/auth/accept",403,{token:pending.data.token,password});
  const updated = await post("/api/admin/users/pending/invite",200,{},adminAuth);
  await change("pending",{active:false});
  await change("pending",{role:"member"},409);
  await change("pending",{active:true});
  await post("/api/auth/accept",403,{token:updated.data.token,password});
  const invitation = await post("/api/admin/users", 200, memberSpec, adminAuth);
  assert.ok(invitation.data.user.inviteExpiresAt > Date.now());
  const replacement = await post("/api/admin/users/maker/invite", 200, {}, adminAuth);
  await post("/api/auth/accept", 403, { token: invitation.data.token, password });
  const member = await post("/api/auth/accept", 200, { token: replacement.data.token, password });
  const memberCookie = member.cookie.split(";")[0];
  const memberAuth = { cookie: memberCookie };
  await post("/api/auth/accept", 403, { token: replacement.data.token, password });
  await post("/api/auth/mcp-token", 403, {}, memberAuth);
  await onboard(memberCookie);
  await api("/api/admin/users", 403, memberAuth);
  await change("maker", {role:"admin"}, 403, memberAuth);
  await change("maker", {role:"manager"}, 400);
  await change("maker", {role:"admin"});
  await api("/api/admin/users", 200, memberAuth);
  await change("maker", {role:"member"});
  await api("/api/admin/users", 403, memberAuth);
  const transient = (await post("/api/auth/mcp-token",200,{},memberAuth)).data.token;
  const revoke = "/api/admin/users/maker/mcp-token";
  await api(revoke,403,{...memberAuth,method:"DELETE"});
  await api(revoke,401,{bearer:transient,method:"DELETE"});
  await api("/api/design-packs",200,{bearer:transient});
  const keyless = (await api(revoke,200,{...adminAuth,method:"DELETE"})).data.user;
  assert(!keyless.hasMcpToken && !keyless.mcpLastUsedAt && keyless.active);
  await api("/api/design-packs",401,{bearer:transient});
  await api("/api/studio/decks",200,memberAuth);
  const actorSocket = openSocket({ role: "studio", login: "owner" }, { Cookie: memberCookie });
  await once(actorSocket, "connect", { signal: AbortSignal.timeout(5000) });
  const old = (await post("/api/auth/mcp-token",200,{},memberAuth)).data.token;
  await api("/api/design-packs",200,{bearer:old});
  const token = (await post("/api/auth/mcp-token", 200, {}, memberAuth)).data.token;
  await api("/api/design-packs",401,{bearer:old});
  const fresh=(await api("/api/auth/session",200,memberAuth)).data.user;
  assert.ok(fresh.mcpTokenCreatedAt>0);
  assert.equal(fresh.mcpLastUsedAt,null);
  await api("/api/admin/users", 401, { bearer: token });
  assert.equal((await api("/api/auth/session", 200, memberAuth)).data.user.hasMcpToken, true);

  const presetSpec = { packId: "brand", layout: "cover", name: "Обложка", shared: true };
  await post("/api/design-presets", 403, presetSpec, memberAuth);
  const shared = await post("/api/design-presets", 200, presetSpec, adminAuth);
  const personal = await post("/api/design-presets", 200, { ...presetSpec, shared: false }, memberAuth);
  assert.equal(shared.data.preset.shared, true);
  await api(`/api/design-presets/${shared.data.preset.id}`, 403, { ...memberAuth, method: "DELETE" });
  assert.deepEqual(
    (await api("/api/design-packs", 200, { bearer: token })).data.presets.map((p) => p.id),
    [shared.data.preset.id, personal.data.preset.id],
  );
  const upload = {
    format: "cuestage-presets-1",
    presets: [{ packId: "juicy", layout: "tiles", name: "Три аргумента" }],
  };
  const route = "/api/admin/design-presets/import";
  await post(route, 403, upload, memberAuth);
  await post(
    route,
    400,
    { ...upload, presets: [...upload.presets, { ...upload.presets[0], script: "not allowed" }] },
    adminAuth,
  );
  const imported = await post(route, 200, upload, adminAuth);
  assert.equal(imported.data.presets[0].shared, true);
  await post(route, 409, upload, adminAuth);
  const recipe = imported.data.presets[0];
  const editPreset = (id, body, status = 200, auth = adminAuth) =>
    api("/api/admin/design-presets/" + id, status, { ...auth, method:"PATCH", body });
  const definition = { ...upload.presets[0], description:"Сравнение трёх независимых изменений" };
  await editPreset(recipe.id, definition, 403, memberAuth);
  await editPreset(recipe.id, definition, 401, {bearer:token});
  await editPreset(personal.data.preset.id, definition, 404);
  await editPreset(recipe.id, {...definition, script:"blocked"},400);
  await editPreset(recipe.id, {...definition,name:" ОБЛОЖКА "},409);
  const custom = (await editPreset(recipe.id, {...definition, packId:"brand", layout:"B40"})).data.preset;
  assert.equal(custom.layout, "B40");
  await editPreset(recipe.id, {...definition, packId:"juicy", layout:"B40"}, 400);
  const changed = (await editPreset(recipe.id, definition)).data.preset;
  assert.equal(changed.id,recipe.id);
  assert.equal(changed.description,definition.description);
  assert(changed.shared && changed.packVersion && changed.updatedAt);
  assert.equal((await api("/api/design-packs", 200, {bearer:token})).data.presets
    .find(p => p.id === recipe.id).description, definition.description);

  const packed = process.argv.includes("--packed");
  if (packed) {
    for (const name of ["mcp", "brand", "skill"]) {
      const pathName = "/api/team/" + name + ".zip";
      await api(pathName, 401);
      const res = await fetch(base + pathName, { headers: { Cookie: memberCookie } });
      assert.equal(res.status, 200);
      const zip = await JSZip.loadAsync(await res.arrayBuffer());
      if (name === "mcp")
        await writeFile(path.join(dir, "server.mjs"), await zip.file("server.mjs").async("nodebuffer"));
      if (name === "brand") assert.ok(zip.file("start.py") && zip.file("editor/index.html"));
      if (name === "skill") {
        assert.ok(zip.file("cuestage/SKILL.md"));
        assert.ok(zip.file("install.py"));
      }
    }
  }

  mcp = new Client({ name: "cuestage-team-verify", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [packed ? path.join(dir, "server.mjs") : path.resolve("apps/mcp/dist/index.js")],
    env: { ...process.env, CUESTAGE_URL: base, CUESTAGE_TOKEN: token },
  });
  await mcp.connect(transport);
  async function tool(name, args = {}, fail = false) {
    const res = await mcp.callTool({ name, arguments: args });
    assert.equal(Boolean(res.isError), fail, name);
    if (fail) return;
    return JSON.parse(res.content[0].text);
  }

  const prompt = await mcp.getPrompt({ name: "create_cuestage_presentation", arguments: { topic: "Итоги" } });
  assert.match(prompt.messages[0].content.text, /cuestage-local-1/);
  assert.doesNotMatch(prompt.messages[0].content.text, /cuestage_create_deck/);
  await tool("cuestage_create_deck", {title:"Итоги", isPublic:true}, true);
  await post("/api/studio/decks", 400, {title:"Итоги", isPublic:true}, {bearer:token});
  await post("/api/studio/decks/import-json", 400, {config:{slides:[]},isPublic:true}, {bearer:token});
  const check=await tool("cuestage_check_project",{project});
  assert.equal(check.errors,0);
  assert.equal(check.polls,1);
  assert.equal(check.quizzes,1);
  const broken = structuredClone(project);
  broken.slides[0].image = "data:image/png;base64,AA==";
  const failedImage = await tool("cuestage_check_project", {project: broken});
  assert.ok(failedImage.issues.some(i => i.slideNumber === 1 && i.code === "image-format"));
  await tool("cuestage_publish_local_project", {project: broken, confirm: true, requestId: "test-broken"}, true);
  const invalid=structuredClone(project);
  invalid.slides[1].choices=["A","a"];
  const issues=await tool("cuestage_check_project",{project:invalid});
  assert.equal(issues.errors,1);
  assert.equal(issues.issues[0].slideNumber,2);
  const packs = await tool("cuestage_get_style_packs");
  const firstUse = (await api("/api/auth/session", 200, memberAuth)).data.user.mcpLastUsedAt;
  assert.ok(firstUse >= fresh.mcpTokenCreatedAt);
  // The installer and external clients may make requests in the same millisecond.
  const originalNow = Date.now;
  try {
    Date.now = () => firstUse;
    await tool("cuestage_get_style_packs");
    const secondUse = (await api("/api/auth/session", 200, memberAuth)).data.user.mcpLastUsedAt;
    assert.ok(secondUse > firstUse, "a simultaneous authenticated request must advance last use");
    await tool("cuestage_get_style_packs");
    assert.ok((await api("/api/auth/session", 200, memberAuth)).data.user.mcpLastUsedAt > secondUse);
  } finally {
    Date.now = originalNow;
  }
  assert.ok(packs.packs.some((pack) => pack.id === "brand" && pack.version));
  for (const pack of packs.packs) {
    for (const id of ["poster", "section"]) assert.ok(pack.layouts.some(l => l.id === id && l.description));
  }
  await tool("cuestage_publish_local_project", { project, requestId: "test-confirm" }, true);
  assert.deepEqual(packs.packs.map(pack => pack.originalCount), [35, 52, 51]);
  const find = (filter, fail) => tool("cuestage_find_layouts", filter, fail);
  const first = await find({limit: 3});
  assert.equal(first.total, 138);
  assert.equal(first.nextOffset, 3);
  assert.equal((await find({offset:3,limit:1})).layouts[0].id, "J04");
  const trends = await find({kind:"chart",packId:"bets",count:6,query:"динамика"});
  assert.ok(trends.layouts.some(l => l.id === "line"));
  const candidates = [...first.layouts];
  for (let offset = first.nextOffset; offset !== null;) {
    const page = await find({offset, limit:20});
    candidates.push(...page.layouts);
    offset = page.nextOffset;
  }
  assert.equal(new Set(candidates.map(item => item.id)).size, 138);
  for (const item of candidates) {
    const detail = await find({layoutId:item.id});
    assert.equal(detail.example.designLayout, item.id);
    assert.equal(detail.packId, item.packId);
    assert.ok(detail.slots.every(slot => slot.label && slot.path));
  }
  assert.equal((await find({packId:"brand",layoutId:"B43"})).slots.filter(s=>s.type==="series").length, 4);
  await find({packId:"brand",layoutId:"J01"}, true);
  const ring = await find({layoutId:"B40"});
  assert.equal(ring.packId, "brand");
  assert.ok(ring.avoid && ring.fields.length && ring.slots.some(s => s.path === "templateValues.n7"));
  const example = { ...ring.example, id:"original-ring", title:"Структура подключений",
    templateValues:{n7:"40%",n8:"30%",n9:"20%",n10:"10%"} };
  project.slides.push(example);
  assert.ok((await tool("cuestage_check_project",{project})).issues.some(i=>i.code==="original-example"));
  const args = { project, requestId: "test-publish", confirm: true, includeNotes: true };
  await tool("cuestage_publish_local_project", {...args, project: invalid}, true);
  const publication = await tool("cuestage_publish_local_project", args);
  const again = await tool("cuestage_publish_local_project", args);
  const deckId = publication.deck.id;
  assert.equal(again.deck.id, deckId);
  await tool("cuestage_share_deck", { deckId, isPublic: true }, true);
  await api(`/api/studio/decks/${deckId}/share`, 400, {
    method: "PUT", bearer: token, body: {isPublic:true}
  });
  const sharingResult = await tool("cuestage_share_deck", { deckId, isPublic: false, confirm: true });
  assert.equal(sharingResult.meta.isPublic, false);
  // The system administrator has no implicit access to another author's private deck.
  const adminList = await api("/api/studio/decks", 200, adminAuth);
  assert.ok(!adminList.data.decks.some(d => d.id === deckId));
  await api(`/api/studio/decks/${deckId}/version`, 403, adminAuth);
  await api(`/api/decks/${deckId}/public`, 404, adminAuth);
  const uninvited = openSocket({ role: "director", deckId }, { Cookie: adminCookie });
  await once(uninvited, "connect_error", { signal: AbortSignal.timeout(5000) });
  uninvited.close();
  await tool("cuestage_publish_local_project", { ...args, includeNotes: false }, true);
  const version = await tool("cuestage_get_deck_version", { deckId });
  assert.ok(version.version > 0);
  const full = (await tool("cuestage_get_deck", { deckId })).deck;
  assert.equal(full.slides[0].speakerNotes, project.slides[0].notes);
  const original = full.slides.find(slide => slide.designLayout === "B40");
  assert.deepEqual(original.data.templateValues, example.templateValues);
  await tool("cuestage_update_slide", { deckId,slideId:original.id,data:{headline:"Изменённый заголовок"} });
  const updatedRing = (await tool("cuestage_get_deck", {deckId})).deck.slides.find(s => s.id === original.id);
  assert.deepEqual(updatedRing.data.templateValues, example.templateValues);
  assert.equal(updatedRing.data.headline, "Изменённый заголовок");
  await tool("cuestage_update_slide", {deckId,slideId:original.id,data:{templateValues:{bad:"value"}}}, true);
  assert.equal(full.slides[0].design, "brand");
  assert.equal(full.slides[0].designLayout, "cover");
  assert.deepEqual(full.speakers, []);
  assert.equal(full.stageKey, "");
  assert.equal(JSON.stringify(full).includes(project.slides[0].comment), false);
  await api(`/api/decks/${deckId}/public`, 404, { headers: spoofed });
  await api(`/api/decks/${deckId}/export/json`, 401, { headers: spoofed });
  const suspicious = openSocket({ role: "director", deckId, login: "maker", directorKey: "public" });
  await once(suspicious, "connect_error", { signal: AbortSignal.timeout(5000) });

  await verifyBodies(memberAuth);
  const mediaCheck = await verifyMedia(memberAuth, adminAuth);
  const director = openSocket({ role: "director", deckId }, { Cookie: memberCookie });
  await once(director, "connect", { signal: AbortSignal.timeout(5000) });
  await tool("cuestage_start_broadcast", { deckId }, true);
  const started = await tool("cuestage_start_broadcast", { deckId, confirm: true });
  assert.equal(started.broadcast.isLive, true);
  assert.equal(new URL(started.broadcast.directorUrl).search, "");
  const publicConfig = await api(`/api/decks/${deckId}/public`, 200);
  assert.equal(publicConfig.data.slides[0].speakerNotes, "");
  const ownerPreview = await api(`/api/decks/${deckId}/public`, 200, memberAuth);
  assert.equal(ownerPreview.data.slides[0].speakerNotes, "");
  const audience = openSocket({ role: "audience", deckId, name: "Зритель" });
  const [viewerDeck] = await once(audience, "deck:updated", { signal: AbortSignal.timeout(5000) });
  assert.equal(viewerDeck.slides[0].speakerNotes, "");
  await verifyRoom(openSocket,deckId,director,memberAuth,adminAuth);
  const viewerLeft = once(audience, "disconnect", { signal: AbortSignal.timeout(5000) });
  await tool("cuestage_stop_broadcast", { deckId }, true);
  await post(`/api/studio/decks/${deckId}/broadcast/stop`, 400, {}, {bearer:token});
  await api(`/api/decks/${deckId}/public`, 200);
  const stopped = await tool("cuestage_stop_broadcast", { deckId, confirm: true });
  assert.equal(stopped.broadcast.isLive, false);
  await viewerLeft;
  await api(`/api/decks/${deckId}/public`, 404);

  await api("/api/admin/design-packs", 200, {
    ...adminAuth,
    method: "PUT",
    body: { enabledPackIds: ["juicy", "bets"] },
  });
  assert.equal((await find({})).total, 86);
  await find({layoutId:"B40"}, true);
  await tool("cuestage_publish_local_project", { ...args, requestId: "test-disabled" }, true);
  // A deck that already uses the disabled pack still takes its own package back, but a new copy does not.
  const ownPackage = await fetch(`${base}/api/studio/decks/${deckId}/package`, { headers: { Cookie: memberCookie } });
  assert.equal(ownPackage.status, 200);
  const packageFile = await ownPackage.blob();
  for (const [query, status] of [["", 400], [`?targetDeckId=${deckId}`, 200]]) {
    const form = new FormData();
    form.set("file", packageFile, "own.cuestage.zip");
    const response = await fetch(`${base}/api/studio/decks/import-package${query}`, {
      method: "POST", headers: { Cookie: memberCookie }, body: form
    });
    assert.equal(response.status, status, `package import ${query}: ${await response.text()}`);
  }
  if (packed) {
    const kit = await tool("cuestage_sync_offline_kit");
    try {
      const bytes = await readFile(kit.path);
      assert.equal(bytes.length, kit.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), kit.sha256);
      const archive = await JSZip.loadAsync(bytes);
      const catalog = JSON.parse(await archive.file("catalog.json").async("string"));
      assert.deepEqual(catalog.enabledPackIds, ["juicy", "bets"]);
      assert.deepEqual(
        catalog.presets.map((p) => p.name),
        ["Три аргумента"],
      );
      assert.ok(catalog.packs.every((p) => p.id !== "brand"));
    } finally {
      await rm(kit.path);
      await rmdir(path.dirname(kit.path));
    }
  }
  const directorLeft = once(director, "disconnect", { signal: AbortSignal.timeout(5000) });
  const studioLeft = once(actorSocket, "disconnect", { signal: AbortSignal.timeout(5000) });
  await api("/api/admin/users/maker", 200, { ...adminAuth, method: "PATCH", body: { active: false } });
  await Promise.all([directorLeft, studioLeft]);
  await tool("cuestage_list_decks", {}, true);
  if (packed) await tool("cuestage_sync_offline_kit", {}, true);
  await api("/api/studio/decks", 401, memberAuth);
  await api("/api/admin/users/maker", 200, { ...adminAuth, method: "PATCH", body: { active: true } });
  await tool("cuestage_list_decks", {}, true);
  const relogged = await post("/api/auth/login", 200, { login: "MAKER", password });
  assert.deepEqual(relogged.data.user.onboarding.completedSteps, [1, 2, 3]);
  assert.equal(relogged.data.user.hasMcpToken, false);

  await mcp.close();
  mcp = undefined;
  await server.close();
  server = undefined;
  const legacyMedia = "/uploads/existing-media.png";
  await writeFile(path.join(dir, legacyMedia), Buffer.from("existing"));
  const oldDatabase = new DatabaseSync(opts.dbPath);
  const existing = oldDatabase.prepare("SELECT config_json FROM decks WHERE id = ?").get(mediaCheck.privateDeck);
  const legacyConfig = JSON.parse(existing.config_json);
  legacyConfig.slides.push({ id: "old-media", productId: null, layout: "media", speakerNotes: "", data: { headline: "Existing", imageUrl: legacyMedia } });
  oldDatabase.prepare("UPDATE decks SET config_json = ? WHERE id = ?").run(JSON.stringify(legacyConfig), mediaCheck.privateDeck);
  oldDatabase.close();
  server = await startPresentationServer(opts);
  base = `http://127.0.0.1:${server.app.server.address().port}`;
  const mediaAfterRestart = await fetch(base + mediaCheck.media, { headers: { Cookie: relogged.cookie.split(";")[0] } });
  assert.equal(mediaAfterRestart.status, 200);
  assert.equal((await fetch(base + legacyMedia, { headers: { Cookie: relogged.cookie.split(";")[0] } })).status, 200);
  assert.equal((await fetch(base + legacyMedia)).status, 404);
  assert.equal((await fetch(base + mediaCheck.media)).status, 404);
  assert.equal((await api("/api/auth/session", 200, adminAuth)).data.user.onboarding.complete, true);
  await post("/api/auth/bootstrap", 404, bootstrap);
  const persisted = await api(`/api/decks/${deckId}/export/json`, 200, {cookie: relogged.cookie.split(";")[0]});
  assert.equal(persisted.data.reactions.byEmoji["👏"],1);
  assert.equal(persisted.data.quiz.quizzes[0].totalAnswers,0);
  console.log(
    "PASS: team onboarding, revocable accounts and sockets, design catalog, MCP and isolated broadcast",
  );
} finally {
  for (const socket of sockets) socket.disconnect();
  await mcp?.close();
  await server?.close();
  await rm(dir, { force: true, recursive: true });
}
