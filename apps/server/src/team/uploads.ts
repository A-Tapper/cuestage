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
    case "interactive": {
      const style = slide.data.style;
      return [style?.backgroundImageUrl, style?.backgroundVideoUrl, style?.illustrationUrl];
    }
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
      return [
        slide.data.pptxRender?.referenceUrl,
        slide.data.pptxRender?.backgroundUrl,
        slide.data.backgroundImageUrl,
        slide.data.backgroundVideoUrl,
        ...(Array.isArray(slide.data.elements)
          ? slide.data.elements.flatMap((el) => {
              if (!el) return [];
              const layer = el.pptxLayer?.url;
              if (el.type === "image") return [layer, el.imageUrl];
              if (el.type === "video") return [el.mediaUrl, el.imageUrl];
              return [layer];
            })
          : [])
      ];
    default:
      return [];
  }
}

function uploadNames(config: Partial<Pick<PresentationConfig, "slides" | "curtain">>): Set<string> {
  const names = new Set<string>();
  const logo = uploadName(config.curtain?.audienceLogoUrl);
  if (logo) names.add(logo);
  for (const slide of Array.isArray(config.slides) ? config.slides : []) {
    const background = uploadName(slide?.backgroundImage?.url);
    if (background) names.add(background);
    for (const url of mediaUrls(slide)) {
      const name = uploadName(url);
      if (name) names.add(name);
    }
  }
  return names;
}

export class TeamUploads {
  private readonly deckUploadsCache = new Map<string, { updatedAt: number; names: Set<string> }>();

  constructor(private readonly db: AppDatabase) {
    db.db.exec(`CREATE TABLE IF NOT EXISTS upload_owners (
      filename TEXT PRIMARY KEY,
      owner_login TEXT NOT NULL
    )`);
  }

  register(filename: string, login: string): void {
    this.db.db.prepare("INSERT INTO upload_owners (filename, owner_login) VALUES (?, ?)").run(filename, login);
  }

  unregister(filename: string): void {
    this.db.db.prepare("DELETE FROM upload_owners WHERE filename = ?").run(filename);
  }

  canRead(filename: string, login: string, canAccessDeck: (id: string) => boolean): boolean {
    if (login && this.db.db.prepare("SELECT 1 FROM upload_owners WHERE filename = ? AND owner_login = ?")
      .get(filename, login)) return true;

    // Check ACL before loading or parsing full deck JSON, and memoize parsed upload names per deck revision.
    const rows = this.db.db.prepare("SELECT id, updated_at FROM decks WHERE instr(config_json, ?) > 0")
      .all(filename) as { id: string; updated_at: number }[];
    for (const row of rows) {
      if (!canAccessDeck(row.id)) continue;
      let cached = this.deckUploadsCache.get(row.id);
      if (!cached || cached.updatedAt !== row.updated_at) {
        const full = this.db.db.prepare("SELECT config_json FROM decks WHERE id = ?").get(row.id) as
          | { config_json: string }
          | undefined;
        if (!full) continue;
        const names = uploadNames(JSON.parse(full.config_json) as PresentationConfig);
        if (this.deckUploadsCache.size >= 500) {
          const oldest = this.deckUploadsCache.keys().next().value;
          if (oldest) this.deckUploadsCache.delete(oldest);
        }
        cached = { updatedAt: row.updated_at, names };
        this.deckUploadsCache.set(row.id, cached);
      }
      if (cached.names.has(filename)) return true;
    }
    return false;
  }

  attachmentError(
    config: Partial<Pick<PresentationConfig, "slides" | "curtain">>,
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
