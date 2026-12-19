import {
  createDefaultSlide,
  type PollConfig,
  type QuizConfig,
  type Slide,
  type SlideLayout
} from "@annual/shared";

interface ExtractedSlideContent {
  headline: string;
  subtitle: string;
  badge: string;
  items: string[];
}

function extractSlideContent(slide: Slide): ExtractedSlideContent {
  const d = slide.data as unknown as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const headline =
    str(d.headline) ||
    str(d.milestone) ||
    str(d.quote) ||
    str(d.caption) ||
    "";

  const subtitle =
    str(d.subtext) ||
    str(d.lead) ||
    str(d.subtitle) ||
    str(d.summaryText) ||
    str(d.caption) ||
    str(d.author) ||
    "";

  const badge =
    str(d.eyebrow) ||
    str(d.badge) ||
    str(d.statusLabel) ||
    "";

  const items: string[] = [];
  if (Array.isArray(d.highlights)) {
    for (const h of d.highlights) if (typeof h === "string" && h.trim()) items.push(h.trim());
  }
  if (Array.isArray(d.features)) {
    for (const f of d.features) if (typeof f === "string" && f.trim()) items.push(f.trim());
  }
  if (Array.isArray(d.items)) {
    for (const it of d.items) {
      if (typeof it === "string" && it.trim()) items.push(it.trim());
      else if (it && typeof it === "object") {
        const obj = it as Record<string, unknown>;
        const txt = str(obj.title) || str(obj.text) || str(obj.label);
        const desc = str(obj.detail) || str(obj.description) || str(obj.value);
        if (txt) items.push(desc ? `${txt} — ${desc}` : txt);
      }
    }
  }
  if (Array.isArray(d.goals)) {
    for (const g of d.goals) {
      if (g && typeof g === "object") {
        const obj = g as Record<string, unknown>;
        const txt = str(obj.title);
        const desc = str(obj.detail);
        if (txt) items.push(desc ? `${txt} — ${desc}` : txt);
      }
    }
  }
  if (Array.isArray(d.metrics)) {
    for (const m of d.metrics) {
      if (m && typeof m === "object") {
        const obj = m as Record<string, unknown>;
        const label = str(obj.label);
        const value = str(obj.value);
        if (label || value) items.push([value, label].filter(Boolean).join(" "));
      }
    }
  }

  return { headline, subtitle, badge, items: items.slice(0, 8) };
}

export function convertSlideLayout(
  current: Slide,
  nextLayout: SlideLayout,
  kind?: "poll" | "quiz" | "quiz-results"
): { slide: Slide; poll?: PollConfig; quiz?: QuizConfig } {
  const created = createDefaultSlide(current.productId, nextLayout, kind);
  const src = extractSlideContent(current);

  let nextSlide: Slide = {
    ...created.slide,
    id: current.id,
    productId: current.productId,
    speakerNotes: current.speakerNotes,
    design: current.design,
    themeOverride: current.themeOverride,
    bgStyle: current.bgStyle,
    accentOverride: current.accentOverride
  };

  if (nextSlide.layout === "anchor") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        eyebrow: src.badge || nextSlide.data.eyebrow,
        headline: src.headline || nextSlide.data.headline,
        subtext: src.subtitle || nextSlide.data.subtext
      }
    };
  } else if (nextSlide.layout === "hero") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        badge: src.badge || nextSlide.data.badge,
        headline: src.headline || nextSlide.data.headline,
        lead: src.subtitle || nextSlide.data.lead,
        highlights: src.items.length > 0 ? src.items.slice(0, 4) : nextSlide.data.highlights
      }
    };
  } else if (nextSlide.layout === "kpi") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline,
        summaryText: src.subtitle || nextSlide.data.summaryText,
        metrics:
          src.items.length >= 2
            ? src.items.slice(0, 6).map((line, i) => ({
                label: line.slice(0, 40),
                value: nextSlide.layout === "kpi" && nextSlide.data.metrics[i]?.value ? nextSlide.data.metrics[i].value : "—",
                delta: ""
              }))
            : nextSlide.data.metrics
      }
    };
  } else if (nextSlide.layout === "bento") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline,
        subtitle: src.subtitle || nextSlide.data.subtitle,
        items:
          src.items.length > 0
            ? src.items.slice(0, 6).map((line, i) => {
                const [title, ...rest] = line.split("—");
                return {
                  tag: `0${i + 1}`,
                  title: title?.trim() || line,
                  detail: rest.join("—").trim()
                };
              })
            : nextSlide.data.items
      }
    };
  } else if (nextSlide.layout === "summary") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        badge: src.badge || nextSlide.data.badge,
        headline: src.headline || nextSlide.data.headline,
        subtitle: src.subtitle || nextSlide.data.subtitle,
        goals:
          src.items.length > 0
            ? src.items.slice(0, 6).map((line, i) => {
                const [title, ...rest] = line.split("—");
                return {
                  quarter: `Q${(i % 4) + 1}`,
                  title: title?.trim() || line,
                  detail: rest.join("—").trim()
                };
              })
            : nextSlide.data.goals
      }
    };
  } else if (nextSlide.layout === "timeline") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline,
        items:
          src.items.length > 0
            ? src.items.slice(0, 6).map((line, i) => {
                const [title, ...rest] = line.split("—");
                return {
                  quarter: `Шаг ${i + 1}`,
                  title: title?.trim() || line,
                  detail: rest.join("—").trim()
                };
              })
            : nextSlide.data.items
      }
    };
  } else if (nextSlide.layout === "quote") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        eyebrow: src.badge || nextSlide.data.eyebrow,
        quote: src.headline || nextSlide.data.quote,
        author: src.subtitle || nextSlide.data.author
      }
    };
  } else if (nextSlide.layout === "chapter") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        milestone: src.headline || nextSlide.data.milestone,
        statusLabel: src.badge || nextSlide.data.statusLabel
      }
    };
  } else if (nextSlide.layout === "showcase") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline,
        features: src.items.length > 0 ? src.items.slice(0, 5) : nextSlide.data.features
      }
    };
  } else if (nextSlide.layout === "comparison") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline
      }
    };
  } else if (nextSlide.layout === "sandbox") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline,
        caption: src.subtitle || nextSlide.data.caption
      }
    };
  } else if (nextSlide.layout === "canvas") {
    nextSlide = {
      ...nextSlide,
      data: {
        ...nextSlide.data,
        headline: src.headline || nextSlide.data.headline
      }
    };
  }

  return {
    slide: nextSlide,
    poll: created.newPoll,
    quiz: created.newQuiz
  };
}
