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

export function visualUploadNames(config: Partial<Pick<PresentationConfig, "slides" | "curtain">>): Set<string> {
  const names = new Set<string>();
  const logo = uploadName(config.curtain?.audienceLogoUrl);
  if (logo) names.add(logo);
  const phoneBackground = uploadName(config.curtain?.audienceBackgroundUrl);
  if (phoneBackground) names.add(phoneBackground);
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

function attachedNames(config: PresentationConfig): Set<string> {
  const names = visualUploadNames(config);
  for (const name of names) if (/\.mp3$/i.test(name)) names.delete(name);
  const music = uploadName(config.curtain?.musicUrl);
  if (music?.endsWith(".mp3")) names.add(music);
  return names;
}

export class TeamUploads {
  private readonly deckUploads = new Map<string, { version: number; names: Set<string> }>();

  constructor(private readonly db: AppDatabase) {
    db.db.exec(`CREATE TABLE IF NOT EXISTS upload_owners (
      filename TEXT PRIMARY KEY,
      owner_login TEXT NOT NULL
    )`);
    // Without a covering index SQLite walks the whole config_json of each deck to reach its version.
    db.db.exec("CREATE INDEX IF NOT EXISTS decks_id_version ON decks(id, version)");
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

    // Every content change bumps the version, so the index alone tells which decks to parse again.
    const rows = this.db.db.prepare("SELECT id, version FROM decks INDEXED BY decks_id_version").all() as
      { id: string; version: number }[];
    if (this.deckUploads.size > rows.length) {
      const ids = new Set(rows.map(row => row.id));
      for (const id of this.deckUploads.keys()) if (!ids.has(id)) this.deckUploads.delete(id);
    }
    return rows.some(({ id, version }) => this.namesIn(id, version).has(filename) && canAccessDeck(id));
  }

  private namesIn(id: string, version: number): Set<string> {
    const cached = this.deckUploads.get(id);
    if (cached?.version === version) return cached.names;
    const row = this.db.db.prepare("SELECT config_json FROM decks WHERE id = ?").get(id) as { config_json: string };
    const names = attachedNames(JSON.parse(row.config_json) as PresentationConfig);
    this.deckUploads.set(id, { version, names });
    return names;
  }

  // The text search only narrows the rows: a filename typed into a note is not an attachment.
  private inHistory(deckId: string, filename: string): boolean {
    const rows = this.db.db.prepare(
      "SELECT config_json FROM deck_history WHERE deck_id = ? AND instr(config_json, ?) ORDER BY version DESC"
    ).iterate(deckId, filename);
    for (const row of rows) {
      if (attachedNames(JSON.parse(String(row.config_json)) as PresentationConfig).has(filename)) return true;
    }
    return false;
  }

  /** `undoDeckId` also allows files from earlier versions of that same deck. */
  attachmentError(
    names: Set<string>,
    login: string,
    canAccessDeck: (id: string) => boolean,
    undoDeckId?: string
  ): string | undefined {
    for (const name of names) {
      if (!this.canRead(name, login, canAccessDeck) && !(undoDeckId && this.inHistory(undoDeckId, name))) {
        return "Медиафайл недоступен. Загрузите его в рабочее пространство заново.";
      }
    }
  }
}
