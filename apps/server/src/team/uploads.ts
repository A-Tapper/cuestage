import { getOriginalLayout, type PresentationConfig, type Slide } from "@annual/shared";
import type { AppDatabase } from "../db/database.js";

function uploadName(url: unknown): string | undefined {
  if (typeof url !== "string") return;
  const match = /^\/uploads\/([a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)(?:[?#].*)?$/.exec(url);
  return match?.[1];
}

function mediaUrls(slide: Slide): unknown[] {
  if (!slide?.data) return [];
  switch (slide.layout) {
    case "hero":
      if (getOriginalLayout(slide.designLayout)) {
        return Object.values(slide.data.templateValues ?? {});
      }
      return [slide.data.imageUrl];
    case "chapter":
    case "showcase":
    case "media":
      return [slide.data.imageUrl];
    case "quote":
      return [slide.data.avatarUrl];
    case "sandbox":
      return slide.data.mode === "image" || slide.data.mode === "video" ? [slide.data.mediaUrl] : [];
    case "gallery":
      return Array.isArray(slide.data.items) ? slide.data.items.map(item => item?.url) : [];
    case "bento":
      return Array.isArray(slide.data.items) ? slide.data.items.map(item => item?.imageUrl) : [];
    case "canvas":
      return [slide.data.backgroundImageUrl, ...(Array.isArray(slide.data.elements)
        ? slide.data.elements.filter(el => el?.type === "image").map(el => el.imageUrl)
        : [])];
    default:
      return [];
  }
}

function uploadNames(config: Partial<Pick<PresentationConfig, "slides">>): Set<string> {
  const names = new Set<string>();
  for (const slide of Array.isArray(config.slides) ? config.slides : []) {
    for (const url of mediaUrls(slide)) {
      const name = uploadName(url);
      if (name) names.add(name);
    }
  }
  return names;
}

export class TeamUploads {
  constructor(private readonly db: AppDatabase) {
    db.db.exec(`CREATE TABLE IF NOT EXISTS upload_owners (
      filename TEXT PRIMARY KEY,
      owner_login TEXT NOT NULL
    )`);
  }

  register(filename: string, login: string): void {
    this.db.db.prepare("INSERT INTO upload_owners (filename, owner_login) VALUES (?, ?)").run(filename, login);
  }

  canRead(filename: string, login: string, canAccessDeck: (id: string) => boolean): boolean {
    if (login && this.db.db.prepare("SELECT 1 FROM upload_owners WHERE filename = ? AND owner_login = ?")
      .get(filename, login)) return true;

    // Exact media fields only. SQLite first eliminates decks without this filename.
    // This also preserves existing attachments that predate ownership registration.
    const rows = this.db.db.prepare("SELECT id, config_json FROM decks WHERE instr(config_json, ?) > 0")
      .all(filename) as { id: string; config_json: string }[];
    return rows.some(row => canAccessDeck(row.id) &&
      uploadNames(JSON.parse(row.config_json) as PresentationConfig).has(filename));
  }

  attachmentError(
    config: Partial<Pick<PresentationConfig, "slides">>,
    login: string,
    canAccessDeck: (id: string) => boolean
  ): string | undefined {
    for (const name of uploadNames(config)) {
      if (!this.canRead(name, login, canAccessDeck)) {
        return "Медиафайл недоступен. Загрузите его в рабочее пространство заново.";
      }
    }
  }
}
