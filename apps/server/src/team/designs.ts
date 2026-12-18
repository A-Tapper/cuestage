import { randomUUID } from "node:crypto";
import { getOriginalLayout, originalValuesError, originalFigureError, DESIGN_PACKS, type DesignId, type Slide } from "@annual/shared";
import type { FastifyInstance } from "fastify";
import type { AppDatabase } from "../db/database.js";
import { z } from "zod";

const definition = z.object({
  name: z.string().trim().min(1).max(80),
  packId: z.string(),
  layout: z.string(),
  description: z.string().trim().max(256).optional(),
}).strict();

const upload = z
  .object({
    format: z.literal("cuestage-presets-1"),
    presets: z.array(definition).min(1).max(50),
  })
  .strict();

interface Preset {
  id: string;
  name: string;
  packId: DesignId;
  layout: string;
  packVersion: string;
  shared: boolean;
  description?: string;
  updatedAt?: string;
}

export class DesignRegistry {
  constructor(
    private readonly db: AppDatabase,
    private readonly teamMode: boolean,
  ) {}

  enabledPackIds(): DesignId[] {
    const allIds = DESIGN_PACKS.map(({ id }) => id);
    return this.teamMode ? this.db.getKv("team:enabled-design-packs", allIds) : allIds;
  }

  private presets(login: string): Preset[] {
    return this.db.getKv(`team:presets:${login}`, []);
  }

  catalog(login: string, admin: boolean) {
    const enabledPackIds = this.enabledPackIds();
    const packs = admin ? DESIGN_PACKS : DESIGN_PACKS.filter(({ id }) => enabledPackIds.includes(id));
    const presets = login
      ? [...this.presets(""), ...this.presets(login).map((preset) => ({ ...preset, shared: false }))]
      : [];
    return {
      packs,
      enabledPackIds,
      presets: admin ? presets : presets.filter((p) => enabledPackIds.includes(p.packId)),
    };
  }

  validateChanges(slides: Slide[], oldSlides: Slide[] = []): string | undefined {
    const enabled = this.enabledPackIds();
    const existing = new Map(oldSlides.map((slide) => [slide.id, slide]));
    for (const slide of slides) {
      if (!slide || typeof slide !== "object") return "Некорректный слайд";
      const templateError = originalValuesError(slide.design, slide.designLayout,
        slide.layout === "hero" && slide.data?.quizCorrectIndex === undefined,
        slide.layout === "hero" ? slide.data?.templateValues : undefined);
      if (templateError) return templateError;
      if (slide.layout === "hero" && slide.designLayout) {
        const issue = originalFigureError(slide.designLayout, slide.data.templateValues ?? {});
        if (issue) return issue;
      }
      if (!this.teamMode) continue;
      const old = existing.get(slide.id);
      if (old && slide.design === old.design && slide.designLayout === old.designLayout) continue;
      if (slide.design === undefined && slide.designLayout === undefined) continue;
      const pack = DESIGN_PACKS.find(({ id }) => id === slide.design);
      if (!pack || !enabled.includes(pack.id)) return "Этот пакет оформления недоступен команде";
      if (slide.designLayout !== undefined && !getOriginalLayout(slide.designLayout) && !pack.layouts.some(({ id }) => id === slide.designLayout)) {
        return "Этот макет отсутствует в пакете оформления";
      }
    }
  }

  registerRoutes(app: FastifyInstance): void {
    app.get("/api/design-packs", async (req) =>
      this.catalog(req.teamUser?.login ?? "", req.teamUser?.role === "admin" && !req.headers.authorization),
    );
    if (!this.teamMode) return;

    app.put("/api/admin/design-packs", { bodyLimit: 4096 }, async (req, reply) => {
      const { enabledPackIds } = (req.body ?? {}) as { enabledPackIds?: unknown };
      if (
        !Array.isArray(enabledPackIds) ||
        enabledPackIds.some((id) => !DESIGN_PACKS.some((pack) => pack.id === id))
      ) {
        return reply.code(400).send({ error: "Укажите массив идентификаторов пакетов" });
      }
      this.db.setKv("team:enabled-design-packs", Array.from(new Set(enabledPackIds)));
      return this.catalog(req.teamUser!.login, true);
    });

    app.post("/api/admin/design-presets/import", { bodyLimit: 65536 }, async (req, reply) => {
      const parsed = upload.safeParse(req.body);
      if (!parsed.success)
        return reply.code(400).send({ error: "Нужен JSON формата cuestage-presets-1. Скачайте пример." });
      const existing = this.presets("");
      const names = new Set(existing.map((p) => p.name.toLowerCase()));
      const enabled = this.enabledPackIds();
      const additions: Preset[] = [];
      for (const item of parsed.data.presets) {
        const pack = DESIGN_PACKS.find((p) => p.id === item.packId && enabled.includes(p.id));
        if (!pack || !pack.layouts.some((l) => l.id === item.layout))
          return reply.code(400).send({ error: "Неизвестный макет или отключённый стиль в файле" });
        if (names.has(item.name.toLowerCase()))
          return reply.code(409).send({ error: "Название макета повторяется. Проверьте каталог и файл." });
        names.add(item.name.toLowerCase());
        additions.push({
          ...item,
          packId: pack.id,
          packVersion: pack.version,
          id: randomUUID(),
          shared: true,
          updatedAt: new Date().toISOString(),
        });
      }
      if (names.size > 50)
        return reply.code(409).send({ error: "В каталоге может быть до 50 общих макетов" });
      this.db.setKv("team:presets:", [...existing, ...additions]);
      return { presets: additions };
    });

    app.patch<{ Params: { id: string } }>("/api/admin/design-presets/:id", { bodyLimit: 4096 }, async (req, reply) => {
      const parsed = definition.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "Укажите название, стиль и макет из каталога" });
      const existing = this.presets("");
      const index = existing.findIndex(p => p.id === req.params.id);
      if (index < 0) return reply.code(404).send({ error: "Общий макет не найден" });
      const item = parsed.data;
      const pack = DESIGN_PACKS.find(p => p.id === item.packId && this.enabledPackIds().includes(p.id));
      if (!pack?.layouts.some(l => l.id === item.layout)) {
        return reply.code(400).send({ error: "Неизвестный макет или отключённый стиль" });
      }
      if (existing.some((p, i) => i !== index && p.name.toLowerCase() === item.name.toLowerCase())) {
        return reply.code(409).send({ error: "В каталоге уже есть макет с таким названием" });
      }
      const preset: Preset = {
        ...item, id: req.params.id, shared: true,
        packId: pack.id, packVersion: pack.version, updatedAt: new Date().toISOString()
      };
      existing[index] = preset;
      this.db.setKv("team:presets:", existing);
      return { preset };
    });

    app.post("/api/design-presets", { bodyLimit: 4096 }, async (req, reply) => {
      const { name, packId, layout, shared } = (req.body ?? {}) as Record<string, unknown>;
      const pack = DESIGN_PACKS.find(
        ({ id, layouts }) => id === packId && layouts.some((item) => item.id === layout),
      );
      const cleanName = typeof name === "string" ? name.trim() : "";
      if (!cleanName || cleanName.length > 80 || !pack || typeof layout !== "string") {
        return reply.code(400).send({ error: "Укажите имя, пакет и макет из каталога" });
      }
      if (!this.enabledPackIds().includes(pack.id)) {
        return reply.code(403).send({ error: "Этот пакет оформления недоступен команде" });
      }
      if (shared === true && (req.teamUser!.role !== "admin" || req.headers.authorization)) {
        return reply.code(403).send({ error: "Общие пресеты создаёт администратор в Студии" });
      }
      const key = shared === true ? "" : req.teamUser!.login;
      const presets = this.presets(key);
      if (presets.length >= 50) return reply.code(409).send({ error: "В каталоге может быть до 50 макетов" });
      if (shared === true && presets.some(p => p.name.toLowerCase() === cleanName.toLowerCase())) {
        return reply.code(409).send({ error: "В каталоге уже есть макет с таким названием" });
      }
      const preset = {
        id: randomUUID(),
        name: cleanName,
        packId: pack.id,
        layout,
        packVersion: pack.version,
        shared: shared === true,
        updatedAt: new Date().toISOString(),
      };
      this.db.setKv(`team:presets:${key}`, [...presets, preset]);
      return { preset };
    });

    app.delete<{ Params: { id: string } }>("/api/design-presets/:id", async (req, reply) => {
      const isShared = this.presets("").some((item) => item.id === req.params.id);
      if (isShared && (req.teamUser!.role !== "admin" || req.headers.authorization)) {
        return reply.code(403).send({ error: "Общие пресеты удаляет администратор в Студии" });
      }
      const login = isShared ? "" : req.teamUser!.login;
      const presets = this.presets(login);
      const next = presets.filter((item) => item.id !== req.params.id);
      if (next.length === presets.length) return reply.code(404).send({ error: "Пресет не найден" });
      this.db.setKv(`team:presets:${login}`, next);
      return { ok: true };
    });
  }
}
