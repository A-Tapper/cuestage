import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { promisify } from "node:util";
import type { AppDatabase } from "../db/database.js";

export const SESSION_COOKIE = "cuestage_session";
const DAY = 24 * 60 * 60 * 1000;
export const SESSION_AGE = 14 * DAY;
const INVITE_AGE = 7 * DAY;
const deriveKey = promisify(scrypt);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type Role = "admin" | "member";
type User = {
  login: string;
  display_name: string;
  role: Role;
  active: number;
  step: number;
  password: string | null;
  mcp_digest: string | null;
  invite_expires: number | null;
  mcp_created_at: number | null;
  mcp_last_used_at: number | null;
};

export interface TeamUser {
  login: string;
  displayName: string;
  role: Role;
  active: boolean;
  pending: boolean;
  hasMcpToken: boolean;
  mcpLastUsedAt: number | null;
  mcpTokenCreatedAt: number | null;
  inviteExpiresAt: number | null;
  onboarding: { completedSteps: number[]; complete: boolean };
}

export function teamLogin(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const login = value.trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9._-]{1,31}$/.test(login)) return login;
}

export function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 12 && value.length <= 256;
}

export function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function issueToken(): string {
  return randomBytes(32).toString("base64url");
}

function toTeamUser(user: User): TeamUser {
  return {
    login: user.login,
    displayName: user.display_name,
    role: user.role,
    active: user.active === 1,
    pending: user.password === null,
    hasMcpToken: user.mcp_digest !== null,
    mcpLastUsedAt: user.mcp_digest ? user.mcp_last_used_at : null,
    mcpTokenCreatedAt: user.mcp_digest ? user.mcp_created_at : null,
    inviteExpiresAt: user.invite_expires,
    onboarding: {
      completedSteps: Array.from({ length: user.step }, (_, index) => index + 1),
      complete: user.step === 3
    }
  };
}

async function hashPassword(value: string, salt = randomBytes(16).toString("hex")): Promise<string> {
  const hash = (await deriveKey(value, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}

export function readSessionCookie(headers: IncomingHttpHeaders): string | undefined {
  return headers.cookie?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
}

export function isLoopback(remoteAddress: string | undefined): boolean {
  return remoteAddress === "127.0.0.1" || remoteAddress === "::1" || remoteAddress === "::ffff:127.0.0.1";
}

export class TeamAccess {
  private readonly db: AppDatabase["db"];
  private readonly bootstrapDigest: Buffer | undefined;

  constructor(database: AppDatabase, bootstrapToken: string | undefined) {
    this.db = database.db;
    if (bootstrapToken && bootstrapToken.length >= 24 && bootstrapToken.length <= 256) {
      this.bootstrapDigest = Buffer.from(digest(bootstrapToken), "hex");
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS team_users (
        login TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        step INTEGER NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
        password TEXT,
        invite_digest TEXT UNIQUE,
        invite_expires INTEGER,
        mcp_digest TEXT UNIQUE
      );
      CREATE TABLE IF NOT EXISTS team_sessions (
        digest TEXT PRIMARY KEY,
        login TEXT NOT NULL REFERENCES team_users(login) ON DELETE CASCADE,
        expires INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS team_sessions_login ON team_sessions(login);
      CREATE INDEX IF NOT EXISTS team_sessions_expires ON team_sessions(expires);
    `);
    // Additive migration, including workspaces with active invites or keys.
    const columns = this.db.prepare("PRAGMA table_info(team_users)").all() as { name: string }[];
    for (const column of ["mcp_created_at", "mcp_last_used_at"]) {
      if (!columns.some(c => c.name === column)) this.db.exec(`ALTER TABLE team_users ADD COLUMN ${column} INTEGER`);
    }
  }

  private getUser(login: string): User | undefined {
    return this.db.prepare("SELECT * FROM team_users WHERE login = ?").get(login) as User | undefined;
  }

  list(): TeamUser[] {
    return (this.db.prepare("SELECT * FROM team_users ORDER BY login").all() as User[]).map(toTeamUser);
  }

  bootstrapAvailable(): boolean {
    return Boolean(this.bootstrapDigest && !this.db.prepare("SELECT 1 FROM team_users LIMIT 1").get());
  }

  async bootstrap(secret: unknown, login: string, displayName: string, password: string): Promise<boolean> {
    if (!this.bootstrapDigest || typeof secret !== "string" || secret.length > 256) return false;
    if (!timingSafeEqual(this.bootstrapDigest, Buffer.from(digest(secret), "hex"))) return false;
    if (!this.bootstrapAvailable()) return false;
    const hash = await hashPassword(password);
    const result = this.db.prepare(`
      INSERT INTO team_users (login, display_name, role, password)
      SELECT ?, ?, 'admin', ? WHERE NOT EXISTS (SELECT 1 FROM team_users)
    `).run(login, displayName, hash);
    return Number(result.changes) === 1;
  }

  issueInvite(login: string, displayName: string, role: Role): { user: TeamUser; token: string } | undefined {
    const token = issueToken();
    const result = this.db.prepare(`
      INSERT INTO team_users (login, display_name, role, invite_digest, invite_expires)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(login) DO NOTHING
    `).run(login, displayName, role, digest(token), Date.now() + INVITE_AGE);
    if (Number(result.changes) !== 1) return;
    return { user: toTeamUser(this.getUser(login)!), token };
  }

  refreshInvite(login: string): { user: TeamUser; token: string } | undefined {
    const token = issueToken();
    const result = this.db.prepare(`
      UPDATE team_users SET invite_digest = ?, invite_expires = ?
      WHERE login = ? AND active = 1 AND password IS NULL
    `).run(digest(token), Date.now() + INVITE_AGE, login);
    if (Number(result.changes) !== 1) return;
    return { user: toTeamUser(this.getUser(login)!), token };
  }

  async acceptInvite(token: unknown, password: string): Promise<string | undefined> {
    if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return;
    const inviteDigest = digest(token);
    const invite = this.db.prepare(`
      SELECT login FROM team_users
      WHERE invite_digest = ? AND invite_expires > ? AND active = 1 AND password IS NULL
    `).get(inviteDigest, Date.now()) as { login: string } | undefined;
    if (!invite) return;
    const hash = await hashPassword(password);
    const result = this.db.prepare(`
      UPDATE team_users SET password = ?, invite_digest = NULL, invite_expires = NULL
      WHERE login = ? AND invite_digest = ? AND invite_expires > ? AND active = 1 AND password IS NULL
    `).run(hash, invite.login, inviteDigest, Date.now());
    if (Number(result.changes) === 1) return invite.login;
  }

  async checkPassword(login: string, password: string): Promise<boolean> {
    const user = this.getUser(login);
    const salt = user?.password?.split(":")[0] ?? "0".repeat(32);
    const input = await hashPassword(password, salt);
    if (!user?.password || user.active !== 1) return false;
    if (!timingSafeEqual(Buffer.from(input), Buffer.from(user.password))) return false;
    const current = this.getUser(login);
    return current?.active === 1 && current.password === user.password;
  }

  async changePassword(
    login: string,
    currentPassword: string,
    newPassword: string,
    keepSessionToken?: string
  ): Promise<boolean> {
    if (!(await this.checkPassword(login, currentPassword))) return false;
    const hash = await hashPassword(newPassword);
    const result = this.db.prepare("UPDATE team_users SET password = ? WHERE login = ? AND active = 1").run(hash, login);
    if (Number(result.changes) !== 1) return false;
    if (keepSessionToken && TOKEN_PATTERN.test(keepSessionToken)) {
      this.db.prepare("DELETE FROM team_sessions WHERE login = ? AND digest <> ?").run(login, digest(keepSessionToken));
    } else {
      this.db.prepare("DELETE FROM team_sessions WHERE login = ?").run(login);
    }
    return true;
  }

  resetPassword(login: string): { user: TeamUser; token: string } | undefined {
    const token = issueToken();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.db.prepare(`
        UPDATE team_users SET password = NULL, invite_digest = ?, invite_expires = ?,
          mcp_digest = NULL, mcp_created_at = NULL, mcp_last_used_at = NULL
        WHERE login = ? AND active = 1 AND (role = 'member' OR password IS NULL OR EXISTS (
          SELECT 1 FROM team_users
          WHERE login <> ? AND role = 'admin' AND active = 1 AND password IS NOT NULL AND step = 3
        ))
      `).run(digest(token), Date.now() + INVITE_AGE, login, login);
      if (Number(result.changes) !== 1) {
        this.db.exec("ROLLBACK");
        return;
      }
      this.db.prepare("DELETE FROM team_sessions WHERE login = ?").run(login);
      this.db.exec("COMMIT");
      return { user: toTeamUser(this.getUser(login)!), token };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  createSession(login: string): { token: string; user: TeamUser } | undefined {
    const token = issueToken();
    const now = Date.now();
    this.db.prepare("DELETE FROM team_sessions WHERE expires <= ?").run(now);
    const result = this.db.prepare(`
      INSERT INTO team_sessions (digest, login, expires)
      SELECT ?, login, ? FROM team_users WHERE login = ? AND active = 1 AND password IS NOT NULL
    `).run(digest(token), now + SESSION_AGE, login);
    if (Number(result.changes) !== 1) return;
    return { token, user: toTeamUser(this.getUser(login)!) };
  }

  endSession(token: string | undefined): void {
    if (token && TOKEN_PATTERN.test(token)) {
      this.db.prepare("DELETE FROM team_sessions WHERE digest = ?").run(digest(token));
    }
  }

  // Only a caller that can send the cookie again passes onRenew, so the cookie never expires before the session.
  authenticateSession(token: string | undefined, onRenew?: (token: string) => void): TeamUser | null {
    if (!token || !TOKEN_PATTERN.test(token)) return null;
    const now = Date.now();
    const user = this.db.prepare(`
      SELECT team_users.*, expires FROM team_sessions JOIN team_users USING (login)
      WHERE team_sessions.digest = ? AND expires > ? AND active = 1
    `).get(digest(token), now) as User & { expires: number } | undefined;
    if (!user) return null;
    if (onRenew && user.expires < now + SESSION_AGE - DAY) {
      this.db.prepare("UPDATE team_sessions SET expires = ? WHERE digest = ?").run(now + SESSION_AGE, digest(token));
      onRenew(token);
    }
    return toTeamUser(user);
  }

  authenticateBearer(headers: IncomingHttpHeaders): TeamUser | null {
    const token = headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    if (!token) return null;
    const user = this.db.prepare(`
      SELECT * FROM team_users WHERE mcp_digest = ? AND active = 1 AND step = 3
    `).get(digest(token)) as User | undefined;
    if (!user) return null;
    // Every authenticated request must advance the connection check, even in the same millisecond.
    const now = Math.max(Date.now(), (user.mcp_last_used_at ?? 0) + 1);
    this.db.prepare("UPDATE team_users SET mcp_last_used_at = ? WHERE login = ?").run(now, user.login);
    user.mcp_last_used_at = now;
    return toTeamUser(user);
  }

  markStep(login: string, step: number): TeamUser | undefined {
    this.db.prepare("UPDATE team_users SET step = ? WHERE login = ? AND active = 1 AND step = ?")
      .run(step, login, step - 1);
    const current = this.getUser(login);
    if (current?.active === 1 && current.step >= step) return toTeamUser(current);
  }

  rotateMcpToken(login: string): { token: string; user: TeamUser } | undefined {
    const token = issueToken();
    const result = this.db.prepare("UPDATE team_users SET mcp_digest = ?, mcp_created_at = ?, mcp_last_used_at = NULL WHERE login = ? AND active = 1 AND step = 3")
      .run(digest(token), Date.now(), login);
    if (Number(result.changes) === 1) return { token, user: toTeamUser(this.getUser(login)!) };
  }

  revokeMcpToken(login: string): TeamUser | undefined {
    const result = this.db.prepare("UPDATE team_users SET mcp_digest = NULL, mcp_created_at = NULL, mcp_last_used_at = NULL WHERE login = ?").run(login);
    if (Number(result.changes)) return toTeamUser(this.getUser(login)!);
  }

  setRole(login: string, role: Role): TeamUser | undefined {
    // An outstanding link must never grant a different role from the one originally offered.
    // Existing sessions fetch the current role from team_users on every request.
    const result = this.db.prepare(`
      UPDATE team_users SET role = ?, invite_digest = NULL, invite_expires = NULL
      WHERE login = ? AND active = 1 AND role <> ?
        AND (role = 'member' OR password IS NULL OR EXISTS (
          SELECT 1 FROM team_users
          WHERE login <> ? AND role = 'admin' AND active = 1 AND password IS NOT NULL AND step = 3
        ))
    `).run(role, login, role, login);
    if (Number(result.changes)) return toTeamUser(this.getUser(login)!);
  }

  setActive(login: string, active: boolean): TeamUser | undefined {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.db.prepare(`
        UPDATE team_users
        SET active = ?,
          invite_digest = CASE WHEN ? = 1 THEN invite_digest ELSE NULL END,
          invite_expires = CASE WHEN ? = 1 THEN invite_expires ELSE NULL END,
          mcp_digest = CASE WHEN ? = 1 THEN mcp_digest ELSE NULL END
        WHERE login = ? AND (
          ? = 1 OR role = 'member' OR password IS NULL OR EXISTS (
            SELECT 1 FROM team_users
            WHERE login <> ? AND role = 'admin' AND active = 1 AND password IS NOT NULL AND step = 3
          )
        )
      `).run(+active, +active, +active, +active, login, +active, login);
      const user = Number(result.changes) === 1 ? this.getUser(login) : undefined;
      if (user && !active) {
        this.db.prepare("DELETE FROM team_sessions WHERE login = ?").run(login);
        this.db.prepare("UPDATE team_users SET mcp_created_at = NULL, mcp_last_used_at = NULL WHERE login = ?").run(login);
      }
      this.db.exec("COMMIT");
      return user ? toTeamUser(user) : undefined;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
