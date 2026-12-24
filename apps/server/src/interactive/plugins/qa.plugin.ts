import crypto from "node:crypto";
import type { QaQuestion } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

const MAX_QUESTIONS_PER_VIEWER = 10;
const MAX_OPEN_QUESTIONS = 500;

export class QaPlugin implements ServerInteractivePlugin<QaQuestion[]> {
  readonly id = "qa";
  screenOpen = false;
  tickerEnabled = true;
  private productIds = new Set<string>();

  private knownProduct(id: string | null): string | null {
    return id !== null && this.productIds.has(id) ? id : null;
  }

  votesFor(participant: string) {
    const rows = this.db.db.prepare(
      "SELECT question_id FROM qa_upvotes u JOIN qa_questions q ON q.id=u.question_id WHERE u.audience_id=? AND q.deck_id=? AND q.hidden=0"
    ).all(participant, this.scopeKey);
    return rows.map(row => String(row.question_id));
  }

  constructor(
    private readonly db: AppDatabase,
    private readonly scopeKey = ""
  ) {
    // The author's own upvote can be withdrawn, so it cannot identify who asked.
    const columns = db.db.prepare("PRAGMA table_info(qa_questions)").all() as { name: string }[];
    if (!columns.some(column => column.name === "asked_by")) {
      db.db.exec("ALTER TABLE qa_questions ADD COLUMN asked_by TEXT");
    }
  }

  syncProducts(products: { id: string }[] = []): void {
    this.productIds = new Set(products.map(product => product.id));
  }

  submit(payload: { productId: string | null; author: string; text: string; audienceId: string }): { ok: true } | { ok: false; message: string } {
    const cleanText = payload.text.replace(/\r\n?/g, "\n").trim().slice(0, 280);
    if (cleanText.length < 3) {
      return { ok: false, message: "Вопрос слишком короткий" };
    }
    const cleanAuthor = (payload.author || "").replace(/\s+/g, " ").trim().slice(0, 48);
    if (cleanAuthor.length < 2) {
      return { ok: false, message: "Укажите ваше имя (минимум 2 символа)" };
    }
    const cleanAudience = payload.audienceId.trim().slice(0, 80);
    const counts = this.db.db
      .prepare("SELECT COALESCE(SUM(asked_by = ?), 0) AS own, COALESCE(SUM(answered = 0 AND hidden = 0), 0) AS open FROM qa_questions WHERE deck_id = ?")
      .get(cleanAudience, this.scopeKey) as { own: number; open: number };
    if (cleanAudience && counts.own >= MAX_QUESTIONS_PER_VIEWER) {
      return { ok: false, message: `Можно отправить не больше ${MAX_QUESTIONS_PER_VIEWER} вопросов` };
    }
    if (counts.open >= MAX_OPEN_QUESTIONS) {
      return { ok: false, message: "Вопросов уже слишком много. Попробуйте позже" };
    }
    const id = `qa-${crypto.randomUUID()}`;
    const now = Date.now();

    this.db.db
      .prepare(
        "INSERT INTO qa_questions (id, deck_id, product_id, author, text, featured, answered, hidden, created_at, asked_by) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?)"
      )
      .run(id, this.scopeKey, this.knownProduct(payload.productId), cleanAuthor, cleanText, now, cleanAudience || null);

    if (cleanAudience) {
      this.db.db
        .prepare("INSERT OR IGNORE INTO qa_upvotes (question_id, audience_id, created_at) VALUES (?, ?, ?)")
        .run(id, cleanAudience, now);
    }
    return { ok: true };
  }

  toggleUpvote(questionId: string, audienceId: string): { ok: true } | { ok: false; message: string } {
    const cleanAudience = audienceId.trim().slice(0, 80);
    if (!cleanAudience) return { ok: false, message: "Не задан идентификатор зрителя" };

    if (!this.db.db.prepare("SELECT 1 FROM qa_questions WHERE id = ? AND deck_id = ? AND hidden = 0").get(questionId, this.scopeKey)) {
      return {ok:false, message:"Вопрос уже недоступен"};
    }
    const exists = this.db.db
      .prepare("SELECT 1 FROM qa_upvotes WHERE question_id = ? AND audience_id = ?")
      .get(questionId, cleanAudience);

    if (exists) {
      this.db.db.prepare("DELETE FROM qa_upvotes WHERE question_id = ? AND audience_id = ?").run(questionId, cleanAudience);
    } else {
      this.db.db
        .prepare("INSERT INTO qa_upvotes (question_id, audience_id, created_at) VALUES (?, ?, ?)")
        .run(questionId, cleanAudience, Date.now());
    }
    return { ok: true };
  }

  setFeatured(questionId: string | null): void {
    this.db.db.prepare("UPDATE qa_questions SET featured = 0 WHERE deck_id = ?").run(this.scopeKey);
    if (questionId) {
      this.db.db
        .prepare("UPDATE qa_questions SET featured = 1 WHERE id = ? AND deck_id = ? AND hidden = 0")
        .run(questionId, this.scopeKey);
    }
  }

  setAnswered(questionId: string, answered: boolean): void {
    this.db.db
      .prepare("UPDATE qa_questions SET answered = ? WHERE id = ? AND deck_id = ?")
      .run(answered ? 1 : 0, questionId, this.scopeKey);
    if (answered) {
      this.db.db
        .prepare("UPDATE qa_questions SET featured = 0 WHERE id = ? AND deck_id = ?")
        .run(questionId, this.scopeKey);
    }
  }

  setHidden(questionId: string, hidden: boolean): void {
    this.db.db
      .prepare(
        "UPDATE qa_questions SET hidden = ?, featured = CASE WHEN ? = 1 THEN 0 ELSE featured END WHERE id = ? AND deck_id = ?"
      )
      .run(hidden ? 1 : 0, hidden ? 1 : 0, questionId, this.scopeKey);
  }

  // Rows saved before product IDs were checked can hold megabytes: SQLite must not even read them.
  getQuestions(): { list: QaQuestion[]; featuredQaId: string | null } {
    const rows = this.db.db
      .prepare(
        `SELECT q.id, CASE WHEN octet_length(q.product_id) <= 1024 THEN q.product_id END AS product_id, q.author, q.text, q.featured, q.answered, q.hidden, q.created_at,
                COUNT(u.audience_id) AS upvotes
         FROM qa_questions q
         LEFT JOIN qa_upvotes u ON u.question_id = q.id
         WHERE q.deck_id = ?
         GROUP BY q.id
         ORDER BY q.featured DESC, q.answered ASC, upvotes DESC, q.created_at DESC`
      )
      .all(this.scopeKey) as {
      id: string;
      product_id: string | null;
      author: string;
      text: string;
      featured: number;
      answered: number;
      hidden: number;
      created_at: number;
      upvotes: number;
    }[];

    let featuredQaId: string | null = null;
    const list: QaQuestion[] = rows.map((r) => {
      const featured = Boolean(r.featured);
      if (featured) featuredQaId = r.id;
      return {
        id: r.id,
        productId: this.knownProduct(r.product_id),
        author: r.author,
        text: r.text,
        upvotes: Number(r.upvotes),
        featured,
        answered: Boolean(r.answered),
        hidden: Boolean(r.hidden),
        createdAt: Number(r.created_at)
      };
    });

    return { list, featuredQaId };
  }

  getExportData(): QaQuestion[] {
    return this.getQuestions().list;
  }
}
