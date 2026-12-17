import crypto from "node:crypto";
import type { QaQuestion } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

export class QaPlugin implements ServerInteractivePlugin<QaQuestion[]> {
  readonly id = "qa";

  constructor(private readonly db: AppDatabase) {}

  hydrate(): void {
    // Seed 2 realistic starter questions only if table is completely empty
    const row = this.db.db.prepare("SELECT COUNT(*) as cnt FROM qa_questions").get() as { cnt: number };
    if (Number(row?.cnt ?? 0) === 0) {
      const now = Date.now();
      const insertQ = this.db.db.prepare(
        "INSERT INTO qa_questions (id, product_id, author, text, featured, answered, hidden, created_at) VALUES (?, ?, ?, ?, 0, 0, 0, ?)"
      );
      insertQ.run(
        "qa-seed-1",
        "prod-03",
        "Марина К.",
        "Будет ли мобильное приложение CloudPulse с быстрым подтверждением алертов в Q1?",
        now - 120_000
      );
      insertQ.run(
        "qa-seed-2",
        "prod-09",
        "Кирилл Н.",
        "Когда откроете доступ к конструктору агентов PulseAI для нетехнических команд?",
        now - 60_000
      );
      const insertUp = this.db.db.prepare(
        "INSERT OR IGNORE INTO qa_upvotes (question_id, audience_id, created_at) VALUES (?, ?, ?)"
      );
      insertUp.run("qa-seed-1", "seed-u1", now);
      insertUp.run("qa-seed-1", "seed-u2", now);
      insertUp.run("qa-seed-1", "seed-u3", now);
      insertUp.run("qa-seed-2", "seed-u1", now);
      insertUp.run("qa-seed-2", "seed-u4", now);
    }
  }

  submit(payload: { productId: string | null; author: string; text: string; audienceId: string }): { ok: true } | { ok: false; message: string } {
    const cleanText = payload.text.replace(/\s+/g, " ").trim().slice(0, 280);
    if (cleanText.length < 3) {
      return { ok: false, message: "Вопрос слишком короткий" };
    }
    const cleanAuthor = (payload.author || "").replace(/\s+/g, " ").trim().slice(0, 48);
    if (cleanAuthor.length < 2) {
      return { ok: false, message: "Укажите ваше имя (минимум 2 символа)" };
    }
    const id = `qa-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();

    this.db.db
      .prepare(
        "INSERT INTO qa_questions (id, product_id, author, text, featured, answered, hidden, created_at) VALUES (?, ?, ?, ?, 0, 0, 0, ?)"
      )
      .run(id, payload.productId ?? null, cleanAuthor, cleanText, now);

    const cleanAudience = payload.audienceId.trim().slice(0, 80);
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
    this.db.db.prepare("UPDATE qa_questions SET featured = 0").run();
    if (questionId) {
      this.db.db.prepare("UPDATE qa_questions SET featured = 1, hidden = 0 WHERE id = ?").run(questionId);
    }
  }

  setAnswered(questionId: string, answered: boolean): void {
    this.db.db.prepare("UPDATE qa_questions SET answered = ? WHERE id = ?").run(answered ? 1 : 0, questionId);
    if (answered) {
      this.db.db.prepare("UPDATE qa_questions SET featured = 0 WHERE id = ?").run(questionId);
    }
  }

  setHidden(questionId: string, hidden: boolean): void {
    this.db.db
      .prepare("UPDATE qa_questions SET hidden = ?, featured = CASE WHEN ? = 1 THEN 0 ELSE featured END WHERE id = ?")
      .run(hidden ? 1 : 0, hidden ? 1 : 0, questionId);
  }

  getQuestions(): { list: QaQuestion[]; featuredQaId: string | null } {
    const rows = this.db.db
      .prepare(
        `SELECT q.id, q.product_id, q.author, q.text, q.featured, q.answered, q.hidden, q.created_at,
                COUNT(u.audience_id) AS upvotes
         FROM qa_questions q
         LEFT JOIN qa_upvotes u ON u.question_id = q.id
         GROUP BY q.id
         ORDER BY q.featured DESC, q.answered ASC, upvotes DESC, q.created_at DESC`
      )
      .all() as {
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

    const upvoteRows = this.db.db
      .prepare("SELECT question_id, audience_id FROM qa_upvotes")
      .all() as { question_id: string; audience_id: string }[];

    const upvotersMap = new Map<string, string[]>();
    for (const ur of upvoteRows) {
      const arr = upvotersMap.get(ur.question_id) ?? [];
      arr.push(ur.audience_id);
      upvotersMap.set(ur.question_id, arr);
    }

    let featuredQaId: string | null = null;
    const list: QaQuestion[] = rows.map((r) => {
      const featured = Boolean(r.featured);
      if (featured) featuredQaId = r.id;
      return {
        id: r.id,
        productId: r.product_id,
        author: r.author,
        text: r.text,
        upvotes: Number(r.upvotes),
        upvotedBy: upvotersMap.get(r.id) ?? [],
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
