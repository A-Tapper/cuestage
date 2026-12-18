import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  SESSION_AGE,
  SESSION_COOKIE,
  isLoopback,
  readSessionCookie,
  teamLogin,
  validPassword,
  type TeamAccess,
  type TeamUser
} from "./access.js";

declare module "fastify" {
  interface FastifyRequest {
    teamUser: TeamUser | null;
  }
}

function fields(req: FastifyRequest): Record<string, unknown> {
  return req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
}

function displayName(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const name = value.replace(/\s+/g, " ").trim();
  if (name.length >= 1 && name.length <= 80) return name;
}

export function teamRequestOrigin(host: string | undefined, protocol: string): string | undefined {
  if (process.env.PUBLIC_URL) return new URL(process.env.PUBLIC_URL).origin;
  if (!host) return;
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return;
  }
}

export function localBootstrapRequest(req: FastifyRequest): boolean {
  if (!isLoopback(req.raw.socket.remoteAddress)) return false;
  if (Object.keys(req.headers).some((name) => name === "forwarded" || name.startsWith("x-forwarded-"))) return false;
  return /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/.test(req.headers.host || "");
}

function cookieHeader(token: string, maxAge: number, req: FastifyRequest): string {
  const secure = teamRequestOrigin(req.headers.host, req.protocol)?.startsWith("https://") === true;
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function sendSession(access: TeamAccess, login: string, req: FastifyRequest, reply: FastifyReply, enabledPackIds: string[]) {
  const session = access.createSession(login);
  if (!session) return reply.code(403).send({ error: "Доступ к команде закрыт" });
  access.endSession(readSessionCookie(req.headers));
  reply.header("Set-Cookie", cookieHeader(session.token, SESSION_AGE / 1000, req));
  return { teamMode: true, user: session.user, enabledPackIds, bootstrapAvailable: false };
}

function isProtected(path: string): boolean {
  return path.startsWith("/api/studio/") ||
    path.startsWith("/api/admin/") ||
    path.startsWith("/api/team/") ||
    path === "/api/uploads" ||
    path === "/api/design-packs" ||
    path.startsWith("/api/design-presets") ||
    path.startsWith("/api/decks/") && !path.endsWith("/public");
}

function allowBearer(path: string): boolean {
  return path === "/api/team/brand.zip" || path.startsWith("/api/studio/") || path === "/api/design-packs" || path === "/api/health" ||
    path.startsWith("/api/design-presets") || path === "/api/uploads";
}

export function registerTeamAccess(
  app: FastifyInstance,
  access: TeamAccess | undefined,
  disconnectUser: (login: string) => void,
  disconnectSession: (token: string) => void,
  isLive: (deckId: string) => boolean,
  enabledPacks: () => string[]
): void {
  app.decorateRequest("teamUser", null);
  if (!access) {
    app.get("/api/auth/session", async (_req, reply) => {
      reply.header("Cache-Control", "no-store");
      return { teamMode: false, user: null, bootstrapAvailable: false };
    });
    return;
  }

  const attempts = new Map<string, { count: number; expires: number }>();
  let nextCleanup = 0;
  function canAttempt(req: FastifyRequest, operation: string): boolean {
    const now = Date.now();
    if (now > nextCleanup) {
      for (const [key, attempt] of attempts) {
        if (attempt.expires <= now) attempts.delete(key);
      }
      nextCleanup = now + 60_000;
    }
    const key = `${operation}:${req.ip}`;
    let attempt = attempts.get(key);
    if (!attempt || attempt.expires <= now) {
      attempt = { count: 0, expires: now + 10 * 60_000 };
      attempts.set(key, attempt);
    }
    attempt.count++;
    return attempt.count <= 40;
  }

  app.addHook("onRequest", async (req, reply) => {
    const path = req.routeOptions.url ?? req.url.split("?")[0];
    const expectedOrigin = teamRequestOrigin(req.headers.host, req.protocol);
    if (path.startsWith("/brand/")) {
      reply.header("Cache-Control", "private, no-store");
      const user = access.authenticateSession(readSessionCookie(req.headers));
      if (user || localBootstrapRequest(req)) return;
      try {
        const referrer = new URL(req.headers.referer ?? "");
        const deckId = referrer.pathname.match(/^\/(?:join|stage|audience)\/([^/]+)\/?$/)?.[1];
        if (referrer.origin === expectedOrigin && deckId && isLive(decodeURIComponent(deckId))) return;
      } catch {
        // A missing or malformed referrer does not identify a live deck.
      }
      return reply.code(404).send({ error: "Ресурс недоступен" });
    }
    if (!path.startsWith("/api/")) return;
    reply.header("Cache-Control", "no-store");
    // A browser on a different site cannot log a user in or make cookie-authenticated requests.
    if (req.headers.origin && req.headers.origin !== expectedOrigin ||
        req.headers["sec-fetch-site"] === "cross-site" && req.method !== "GET" && req.method !== "HEAD") {
      return reply.code(403).send({ error: "Запрос с другого сайта отклонён" });
    }
    if (allowBearer(path) && req.headers.authorization) {
      req.teamUser = access.authenticateBearer(req.headers);
    } else {
      req.teamUser = access.authenticateSession(readSessionCookie(req.headers));
    }

    if (!isProtected(path)) return;
    if (!req.teamUser) {
      return reply.code(401).send({ error: "Войдите в рабочее пространство" });
    }
    if (!req.teamUser.onboarding.complete) {
      return reply.code(403).send({ error: "Пройдите вводное демо", code: "ONBOARDING_REQUIRED" });
    }
    if (path.startsWith("/api/admin/") && req.teamUser.role !== "admin") {
      return reply.code(403).send({ error: "Требуется роль администратора" });
    }
  });

  app.get("/api/auth/session", async (req) => ({
    teamMode: true,
    user: req.teamUser,
    enabledPackIds: req.teamUser ? enabledPacks() : undefined,
    bootstrapAvailable: localBootstrapRequest(req) && access.bootstrapAvailable()
  }));

  app.post("/api/auth/bootstrap", { bodyLimit: 4096 }, async (req, reply) => {
    if (!localBootstrapRequest(req) || !access.bootstrapAvailable()) {
      return reply.code(404).send({ error: "Первичная настройка недоступна" });
    }
    if (!canAttempt(req, "bootstrap")) return reply.code(429).send({ error: "Повторите попытку позже" });
    const { token, login: rawLogin, displayName: rawName, password } = fields(req);
    const login = teamLogin(rawLogin);
    const name = displayName(rawName);
    if (!login || !name || !validPassword(password)) {
      return reply.code(400).send({ error: "Укажите логин, имя и пароль от 12 до 256 символов" });
    }
    if (!(await access.bootstrap(token, login, name, password))) {
      return reply.code(403).send({ error: "Первичная настройка с этим ключом недоступна" });
    }
    return sendSession(access, login, req, reply, enabledPacks());
  });

  app.post("/api/auth/login", { bodyLimit: 4096 }, async (req, reply) => {
    if (!canAttempt(req, "login")) return reply.code(429).send({ error: "Повторите попытку позже" });
    const { login: rawLogin, password } = fields(req);
    const login = teamLogin(rawLogin);
    if (!login || !validPassword(password) || !(await access.checkPassword(login, password))) {
      return reply.code(401).send({ error: "Логин или пароль не подошли" });
    }
    return sendSession(access, login, req, reply, enabledPacks());
  });

  app.post("/api/auth/accept", { bodyLimit: 4096 }, async (req, reply) => {
    if (!canAttempt(req, "accept")) return reply.code(429).send({ error: "Повторите попытку позже" });
    const { token, password } = fields(req);
    if (!validPassword(password)) {
      return reply.code(400).send({ error: "Укажите пароль от 12 до 256 символов" });
    }
    const login = await access.acceptInvite(token, password);
    if (!login) return reply.code(403).send({ error: "Приглашение недействительно или истекло" });
    return sendSession(access, login, req, reply, enabledPacks());
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token = readSessionCookie(req.headers);
    access.endSession(token);
    if (token) disconnectSession(token);
    reply.header("Set-Cookie", cookieHeader("", 0, req));
    return { ok: true };
  });

  app.post("/api/auth/password", { bodyLimit: 4096 }, async (req, reply) => {
    if (!req.teamUser) return reply.code(401).send({ error: "Войдите в рабочее пространство" });
    if (!canAttempt(req, "password")) return reply.code(429).send({ error: "Повторите попытку позже" });
    const { currentPassword, newPassword } = fields(req);
    if (typeof currentPassword !== "string" || currentPassword.length === 0 || !validPassword(newPassword)) {
      return reply.code(400).send({ error: "Укажите текущий пароль и новый пароль от 12 до 256 символов" });
    }
    const ok = await access.changePassword(
      req.teamUser.login,
      currentPassword,
      newPassword,
      readSessionCookie(req.headers)
    );
    if (!ok) return reply.code(401).send({ error: "Текущий пароль не подошёл" });
    return { ok: true };
  });

  app.post("/api/onboarding/progress", { bodyLimit: 4096 }, async (req, reply) => {
    if (!req.teamUser) return reply.code(401).send({ error: "Войдите в рабочее пространство" });
    const { step } = fields(req);
    if (step !== 1 && step !== 2 && step !== 3) {
      return reply.code(400).send({ error: "Укажите номер шага от 1 до 3" });
    }
    const user = access.markStep(req.teamUser.login, step);
    if (!user) return reply.code(409).send({ error: "Завершите предыдущий шаг" });
    return { user };
  });

  app.post("/api/auth/mcp-token", async (req, reply) => {
    if (!req.teamUser) return reply.code(401).send({ error: "Войдите в рабочее пространство" });
    const result = access.rotateMcpToken(req.teamUser.login);
    if (!result) return reply.code(403).send({ error: "Пройдите вводное демо" });
    return result;
  });

  app.delete("/api/auth/mcp-token", async (req, reply) => {
    if (!req.teamUser) return reply.code(401).send({ error: "Войдите в рабочее пространство" });
    return { user: access.revokeMcpToken(req.teamUser.login) };
  });

  app.get("/api/admin/users", async () => ({ users: access.list() }));
  app.post("/api/admin/users", { bodyLimit: 4096 }, async (req, reply) => {
    const { login: rawLogin, displayName: rawName, role } = fields(req);
    const login = teamLogin(rawLogin);
    const name = displayName(rawName);
    if (!login || !name || (role !== "admin" && role !== "member")) {
      return reply.code(400).send({ error: "Проверьте логин, имя и роль" });
    }
    const invitation = access.issueInvite(login, name, role);
    if (!invitation) return reply.code(409).send({ error: "Этот логин уже занят" });
    return invitation;
  });

  app.post<{ Params: { login: string } }>("/api/admin/users/:login/invite", async (req, reply) => {
    const login = teamLogin(req.params.login);
    const invitation = login ? access.refreshInvite(login) : undefined;
    if (!invitation) return reply.code(409).send({ error: "Для этой учётной записи приглашение недоступно" });
    return invitation;
  });

  app.post<{ Params: { login: string } }>("/api/admin/users/:login/reset-password", async (req, reply) => {
    const login = teamLogin(req.params.login);
    if (!login) return reply.code(400).send({ error: "Проверьте логин участника" });
    if (login === req.teamUser!.login) {
      return reply.code(409).send({ error: "Свой пароль измените в настройках профиля" });
    }
    const invitation = access.resetPassword(login);
    if (!invitation) {
      return reply.code(409).send({
        error: "Нельзя сбросить пароль этого участника (проверьте статус или наличие другого администратора)"
      });
    }
    disconnectUser(login);
    return invitation;
  });

  app.patch<{ Params: { login: string } }>("/api/admin/users/:login", { bodyLimit: 4096 }, async (req, reply) => {
    const input = fields(req);
    const { active, role } = input;
    const login = teamLogin(req.params.login);
    if (!login || Object.keys(input).length !== 1) {
      return reply.code(400).send({ error: "Измените роль или состояние доступа по отдельности" });
    }
    if (login === req.teamUser!.login) {
      return reply.code(409).send({ error: "Свою роль и доступ может изменить только другой администратор" });
    }
    if (role === "admin" || role === "member") {
      const user = access.setRole(login, role);
      if (!user) return reply.code(409).send({ error: "Не удалось изменить роль. Обновите список участников и проверьте доступ." });
      return { user };
    }
    if (typeof active !== "boolean") {
      return reply.code(400).send({ error: "Укажите роль или состояние доступа" });
    }
    const user = access.setActive(login, active);
    if (!user) return reply.code(409).send({ error: "Нельзя отозвать доступ последнего действующего администратора" });
    if (!active) disconnectUser(login);
    return { user };
  });

  app.delete<{ Params: { login: string } }>("/api/admin/users/:login/mcp-token", async (req, reply) => {
    const login = teamLogin(req.params.login);
    const user = login ? access.revokeMcpToken(login) : undefined;
    if (!user) return reply.code(404).send({ error: "Участник не найден" });
    return { user };
  });
}
