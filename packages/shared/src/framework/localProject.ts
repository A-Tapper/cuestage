import { MOOD_THEME_LIST, type ThemeId } from "./themes.js";
import type { Slide, PublicPresentationConfig } from "../types/deck.js";
import {
  ALL_QUIZ_GROUPS_ID,
  DEFAULT_QUIZ_GROUP_TITLE,
  quizGroupIdForTitle
} from "../types/interactive.js";
import { DESIGN_IDS, DESIGN_LAYOUTS, getOriginalLayout, originalValuesError, type DesignId } from "./designPacks.js";
import { z } from "zod";

const text = z.string();
const raster = text.regex(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/).optional();
const base = z.object({
  id: text.regex(/^[a-zA-Z0-9_-]+$/),
  title: text,
  notes: text,
  comment: text,
  designLayout: z.enum(DESIGN_LAYOUTS).optional(),
});
const slideSchema = z.discriminatedUnion("kind", [
  base.extend({ kind: z.literal("metric"), value: text, caption: text }).strict(),
  base
    .extend({
      kind: z.literal("story"),
      cards: z.boolean().optional(),
      templateValues: z.record(z.string(), z.string()).optional(),
      body: text,
      items: z.array(text).max(5),
      image: raster,
    })
    .strict(),
  base.extend({ kind: z.literal("image"), image: raster, caption: text, crop: z.boolean() }).strict(),
  base
    .extend({
      kind: z.literal("chart"),
      unit: text,
      caption: text,
      format: z.enum(["bar", "line"]),
      points: z
        .array(z.object({ label: text, value: z.number().finite().nonnegative() }).strict())
        .min(2)
        .max(8),
    })
    .strict(),
  base
    .extend({
      kind: z.literal("question"),
      choices: z.array(text).min(2).max(4),
      correct: z.number().int().nullable(),
      quizGroup: text.optional(),
    })
    .strict(),
  base
    .extend({
      kind: z.literal("quiz-results"),
      quizGroup: text.optional(),
      caption: text.optional(),
    })
    .strict(),
]);
export const localProjectSchema = z
  .object({
    format: z.literal("cuestage-local-1"),
    title: text,
    design: z.enum(DESIGN_IDS).optional(),
    theme: z.custom<ThemeId>((v) => MOOD_THEME_LIST.some((t) => t.id === v)),
    slides: z.array(slideSchema).min(1).max(80),
  })
  .strict()
  .superRefine((project, ctx) => {
    project.slides.forEach((page, index) => {
      const error = originalValuesError(project.design, page.designLayout, page.kind === "story",
        page.kind === "story" ? page.templateValues : undefined);
      if (error) ctx.addIssue({code: "custom", path: ["slides",index,"designLayout"], message:error});
    });
  })
  .refine((p) => new Set(p.slides.map((s) => s.id)).size === p.slides.length)
  .refine((p) =>
    p.slides.every(
      (s) => s.kind !== "question" || s.correct === null || (s.correct >= 0 && s.correct < s.choices.length),
    ),
  );
export type LocalProject = z.infer<typeof localProjectSchema>;
export type LocalPage = LocalProject["slides"][number];
export function toSlide(s: LocalPage, themeOverride: ThemeId, prefix: string, design?: DesignId): Slide {
  const common = { design, designLayout: design ? s.designLayout : undefined, id: prefix + s.id, themeOverride, productId: null, speakerNotes: s.notes };
  const headline = s.title;
  switch (s.kind) {
    case "metric":
      return { ...common, layout: "anchor", data: { headline, bigValue: s.value, subtext: s.caption } };
    case "story":
      if (!getOriginalLayout(s.designLayout) && s.cards && !s.image && s.items.some((x) => x.trim())) {
        return {
          ...common,
          layout: "bento",
          data: {
            headline,
            subtitle: s.body,
            spotlightSteps: true,
            items: s.items.filter((x) => x.trim()).map((title, i) => ({ tag: "0" + (i + 1), title, detail: "" })),
          },
        };
      }
      return {
        ...common,
        layout: "hero",
        data: {
          headline,
          badge: "",
          lead: s.body,
          ...(s.templateValues ? { templateValues: s.templateValues } : {}),
          highlights: s.items,
          imageUrl: s.image,
          progressiveSteps: true,
        },
      };
    case "image":
      return {
        ...common,
        layout: "media",
        data: {
          headline,
          tag: "",
          imageUrl: s.image || "",
          imageFit: s.crop ? "cover" : "contain",
          caption: s.caption,
        },
      };
    case "chart":
      return {
        ...common,
        layout: "chart",
        data: { headline, unit: s.unit, chartType: s.format, points: s.points, subtitle: s.caption },
      };
    // Local questions work without a live voting session.
    case "question":
      return {
        ...common,
        layout: "hero",
        data: {
          headline,
          quizCorrectIndex: s.correct,
          badge: s.correct === null ? "Обсуждение" : s.quizGroup?.trim() || "Квиз",
          lead: "",
          highlights: s.choices.map((x, i) => i + 1 + ". " + x),
        },
      };
    case "quiz-results":
      return {
        ...common,
        layout: "hero",
        data: {
          headline: headline || "Итоги квиза",
          badge:
            s.quizGroup?.trim() && s.quizGroup.trim() !== ALL_QUIZ_GROUPS_ID
              ? `Итоги · ${s.quizGroup.trim()}`
              : "Итоги квиза",
          lead:
            s.caption?.trim() ||
            "Рейтинг участников и набранные баллы по вопросам квиза появятся в эфире Studio.",
          highlights: [],
        },
      };
  }
}


/** Local preview/export keeps question reveals offline. Studio replaces them with live activities. */
export function toStudioDeck(input: LocalProject, includeNotes = false, live = true): PublicPresentationConfig {
  const project = localProjectSchema.parse(input);
  const deck: PublicPresentationConfig = {
    title:project.title, subtitle:"", year:new Date().getFullYear(), stageKey:"",
    curtain:{ badge:"",title:project.title,subtitle:"",effect:"prism" },
    products:[], speakers:[], polls:Object.create(null), quizzes:Object.create(null), slides:[]
  };
  for (const page of project.slides) {
    const slide = toSlide(page,project.theme,"",project.design);
    if(!includeNotes) slide.speakerNotes="";
    if(page.kind === "question"){
      const id = live ? "activity-"+page.id : page.id;
      const question = {id,productId:null,question:page.title,options:page.choices};
      if(page.correct === null) deck.polls[id] = question;
      else {
        const quizGroupTitle = page.quizGroup?.trim() || DEFAULT_QUIZ_GROUP_TITLE;
        deck.quizzes[id] = {
          ...question,
          correctIndex: page.correct,
          durationSec: 30,
          quizGroupId: quizGroupIdForTitle(quizGroupTitle),
          quizGroupTitle
        };
      }
      if(live) {
        deck.slides.push({ id:slide.id, productId:null, design:project.design,
          layout:"interactive",themeOverride:project.theme,speakerNotes:slide.speakerNotes,
          data:{interactiveType: page.correct === null?"poll":"quiz",interactiveId:id,headline:page.title,subtitle:""} });
        continue;
      }
    }
    if(page.kind === "quiz-results" && live) {
      const rawGroup = page.quizGroup?.trim();
      const groupId = rawGroup === ALL_QUIZ_GROUPS_ID ? ALL_QUIZ_GROUPS_ID : quizGroupIdForTitle(rawGroup);
      deck.slides.push({
        id: slide.id,
        productId: null,
        design: project.design,
        layout: "interactive",
        themeOverride: project.theme,
        speakerNotes: slide.speakerNotes,
        data: {
          interactiveType: "quiz-results",
          interactiveId: groupId,
          headline: page.title || "Итоги квиза",
          subtitle: page.caption?.trim() || (rawGroup && rawGroup !== ALL_QUIZ_GROUPS_ID ? rawGroup : "Таблица лидеров")
        }
      });
      continue;
    }
    deck.slides.push(slide);
  }
  return deck;
}
