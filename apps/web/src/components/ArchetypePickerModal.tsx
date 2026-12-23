import { Fragment, useEffect, useMemo, useState } from "react";
import {
  SLIDE_ARCHETYPES,
  createDefaultSlide,
  type DesignId,
  type PresentationSnapshot,
  type PublicPresentationConfig,
  type Slide,
  type SlideLayout
} from "@annual/shared";
import { Search } from "lucide-react";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { HandoffSlide, usesHandoff } from "../handoff/HandoffSlide";
import { EditorDialog } from "../local/EditorDialog";

export interface ServerSlideTemplate {
  id: string;
  name: string;
  category: string;
  source: string;
  description: string;
  slide: Extract<Slide, { layout: "canvas" }>;
}

interface ArchetypePickerModalProps {
  open: boolean;
  onClose: () => void;
  onPick: (layout: SlideLayout, kind?: "poll" | "quiz" | "quiz-results") => void;
  serverTemplates?: ServerSlideTemplate[];
  onPickServerTemplate?: (template: ServerSlideTemplate) => void;
  initialCategory?: string;
  design?: DesignId;
  mode?: "add" | "replace";
  currentLayout?: SlideLayout;
  /** Interactive slides share one layout; without the kind none of them is marked as current. */
  currentKind?: "poll" | "quiz" | "quiz-results";
}

const POPULAR_KEYS = new Set([
  "hero:",
  "kpi:",
  "bento:",
  "showcase:",
  "canvas:",
  "interactive:quiz"
]);

const SERVER_TAB = "Коллекция сервера";

const templates = SLIDE_ARCHETYPES.map((t) => ({
  ...t,
  sample: createDefaultSlide(null, t.layout, t.kind).slide
}));

const templateCategories = [...new Set(templates.map((t) => t.category))];
const baseCategories = ["Популярные", "Все", ...templateCategories];
const isPopular = (t: (typeof templates)[number]) => POPULAR_KEYS.has(`${t.layout}:${t.kind || ""}`);

function ServerTemplatePreview({ slide }: { slide: Extract<Slide, { layout: "canvas" }> }) {
  const miniDeck = useMemo<PublicPresentationConfig>(
    () => ({
      title: "",
      subtitle: "",
      year: 2026,
      stageKey: "",
      curtain: { badge: "", title: "", subtitle: "", effect: "spotlights" },
      speakers: [],
      products: [],
      slides: [slide],
      polls: {},
      quizzes: {}
    }),
    [slide]
  );
  const miniSnapshot = useMemo<PresentationSnapshot>(
    () => ({
      activeDeckId: "preview",
      currentSlideIndex: 0,
      currentStepIndex: 0,
      curtainOpen: true,
      curtainEffect: "spotlights",
      floorMode: "open",
      manualSpeakerId: null,
      activeSpeakerIds: [],
      connectedSpeakers: [],
      audienceCount: 0,
      updatedAt: 0,
      interactive: {
        activePollId: null,
        polls: {},
        activeQuizId: null,
        quizzes: {},
        leaderboard: [],
        qa: [],
        featuredQaId: null,
        reactionsEnabled: false
      }
    }),
    []
  );
  return (
    <div className="le-srv-preview" aria-hidden="true" inert>
      <StageCanvas deck={miniDeck} snapshot={miniSnapshot} overrideSlide={slide} overrideStepIndex={0} enableCurtain={false}>
        <SlideRenderer deck={miniDeck} snapshot={miniSnapshot} overrideSlide={slide} overrideStepIndex={0} animate={false} />
      </StageCanvas>
    </div>
  );
}

function LayoutWireframe({ layout, kind }: { layout: SlideLayout; kind?: "poll" | "quiz" | "quiz-results" }) {
  return (
    <div className="le-wf" data-layout={layout} data-kind={kind || ""} aria-hidden="true">
      {layout === "anchor" && (
        <div className="le-wf-center">
          <i className="le-wf-pill" style={{ width: "30%" }} />
          <b className="le-wf-big">42%</b>
          <i className="le-wf-line" style={{ width: "58%" }} />
        </div>
      )}
      {layout === "hero" && (
        <div className="le-wf-col">
          <i className="le-wf-pill" style={{ width: "26%" }} />
          <i className="le-wf-title" style={{ width: "78%" }} />
          <i className="le-wf-line" style={{ width: "62%" }} />
          <div className="le-wf-row">
            <span className="le-wf-chip" />
            <span className="le-wf-chip" />
            <span className="le-wf-chip" />
          </div>
        </div>
      )}
      {layout === "kpi" && (
        <div className="le-wf-col">
          <i className="le-wf-title" style={{ width: "44%" }} />
          <div className="le-wf-grid3">
            <div className="le-wf-card"><b>+42%</b><i className="le-wf-line" /></div>
            <div className="le-wf-card"><b>1.2M</b><i className="le-wf-line" /></div>
            <div className="le-wf-card"><b>99.9%</b><i className="le-wf-line" /></div>
          </div>
        </div>
      )}
      {layout === "bento" && (
        <div className="le-wf-bento">
          <div className="le-wf-card le-wf-span2"><i className="le-wf-title" style={{ width: "55%" }} /><i className="le-wf-line" style={{ width: "80%" }} /></div>
          <div className="le-wf-card"><i className="le-wf-line" /></div>
          <div className="le-wf-card"><i className="le-wf-line" /></div>
          <div className="le-wf-card le-wf-span2"><i className="le-wf-line" style={{ width: "70%" }} /></div>
        </div>
      )}
      {layout === "timeline" && (
        <div className="le-wf-col">
          <i className="le-wf-title" style={{ width: "46%" }} />
          <div className="le-wf-timeline">
            <span /><span /><span /><span />
          </div>
          <div className="le-wf-grid4">
            <i className="le-wf-line" /><i className="le-wf-line" /><i className="le-wf-line" /><i className="le-wf-line" />
          </div>
        </div>
      )}
      {layout === "comparison" && (
        <div className="le-wf-grid2">
          <div className="le-wf-card"><i className="le-wf-pill" style={{ width: "40%" }} /><i className="le-wf-line" /><i className="le-wf-line" style={{ width: "72%" }} /></div>
          <div className="le-wf-card le-wf-card-accent"><i className="le-wf-pill" style={{ width: "40%" }} /><i className="le-wf-line" /><i className="le-wf-line" style={{ width: "78%" }} /></div>
        </div>
      )}
      {layout === "showcase" && (
        <div className="le-wf-split">
          <div className="le-wf-media" />
          <div className="le-wf-col"><i className="le-wf-title" style={{ width: "80%" }} /><i className="le-wf-line" /><i className="le-wf-line" style={{ width: "68%" }} /></div>
        </div>
      )}
      {layout === "quote" && (
        <div className="le-wf-center">
          <b className="le-wf-quote">“</b>
          <i className="le-wf-title" style={{ width: "76%" }} />
          <i className="le-wf-line" style={{ width: "36%" }} />
        </div>
      )}
      {layout === "chapter" && (
        <div className="le-wf-chapter">
          <i className="le-wf-pill" style={{ width: "26%" }} />
          <i className="le-wf-title" style={{ width: "68%" }} />
        </div>
      )}
      {layout === "summary" && (
        <div className="le-wf-col">
          <i className="le-wf-title" style={{ width: "46%" }} />
          <div className="le-wf-list">
            <div><em /> <i className="le-wf-line" /></div>
            <div><em /> <i className="le-wf-line" style={{ width: "78%" }} /></div>
            <div><em /> <i className="le-wf-line" style={{ width: "64%" }} /></div>
          </div>
        </div>
      )}
      {layout === "sandbox" && (
        <div className="le-wf-col">
          <i className="le-wf-title" style={{ width: "40%" }} />
          <div className="le-wf-media le-wf-media-tall"><span>HTML / Video</span></div>
        </div>
      )}
      {layout === "canvas" && (
        <div className="le-wf-canvas">
          <div className="le-wf-float-a" />
          <div className="le-wf-float-b" />
          <div className="le-wf-float-c" />
        </div>
      )}
      {layout === "interactive" && kind === "quiz-results" && (
        <div className="le-wf-col">
          <i className="le-wf-pill" style={{ width: "36%" }} />
          <div className="le-wf-bars">
            <span style={{ width: "86%" }} />
            <span style={{ width: "62%" }} />
            <span style={{ width: "44%" }} />
          </div>
        </div>
      )}
      {layout === "interactive" && kind !== "quiz-results" && (
        <div className="le-wf-col">
          <i className="le-wf-pill" style={{ width: "30%" }} />
          <i className="le-wf-title" style={{ width: "74%" }} />
          <div className="le-wf-options">
            <span />
            <span className={kind === "quiz" ? "is-right" : ""} />
          </div>
        </div>
      )}
      {!["anchor", "hero", "kpi", "bento", "timeline", "comparison", "showcase", "quote", "chapter", "summary", "sandbox", "canvas", "interactive"].includes(layout) && (
        <div className="le-wf-center">
          <i className="le-wf-title" style={{ width: "60%" }} />
          <i className="le-wf-line" style={{ width: "45%" }} />
        </div>
      )}
    </div>
  );
}

export function ArchetypePickerModal({
  open,
  onClose,
  onPick,
  serverTemplates = [],
  onPickServerTemplate,
  initialCategory,
  design,
  mode = "add",
  currentLayout,
  currentKind
}: ArchetypePickerModalProps) {
  const hasServer = serverTemplates.length > 0 && Boolean(onPickServerTemplate);
  const categories = useMemo(
    () => (hasServer ? [baseCategories[0], SERVER_TAB, ...baseCategories.slice(1)] : baseCategories),
    [hasServer]
  );
  const [category, setCategory] = useState(initialCategory || "Популярные");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    if (initialCategory && (initialCategory !== SERVER_TAB || hasServer)) {
      setCategory(initialCategory);
    } else if (category === SERVER_TAB && !hasServer) {
      setCategory("Популярные");
    }
    setQuery("");
  }, [open, initialCategory, hasServer]);

  const q = query.trim().toLowerCase();

  const filteredServer = useMemo(() => {
    if (!hasServer) return [];
    if (!q && category !== SERVER_TAB) return [];
    return serverTemplates.filter((t) => {
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.source.toLowerCase().includes(q)
      );
    });
  }, [hasServer, serverTemplates, category, q]);

  const filtered = useMemo(() => {
    if (!q && category === SERVER_TAB) return [];
    return templates.filter((t) => {
      const catMatch = q
        ? true
        : category === "Все"
          ? true
          : category === "Популярные"
            ? isPopular(t)
            : t.category === category;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        t.label.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [category, q]);

  if (!open) return null;

  const groups: { title?: string; items: typeof templates }[] =
    !q && category === "Все"
      ? templateCategories.map((title) => ({
          title,
          items: templates
            .filter((t) => t.category === title)
            .sort((a, b) => Number(isPopular(b)) - Number(isPopular(a)))
        }))
      : [{ items: filtered }];

  return (
    <EditorDialog
      title={mode === "replace" ? "Сменить макет слайда" : "Добавить слайд"}
      close={onClose}
      wide
      footer={
        <p className="le-hint">
          {category === SERVER_TAB
            ? "Серверные шаблоны полностью редактируемые — кликните дважды по любому тексту на холсте."
            : mode === "replace"
              ? "Заголовок, подпись и пункты текущего слайда перенесутся в новый макет автоматически."
              : "В примерах показаны учебные данные. Замените их своими."}
        </p>
      }
    >
      <div className="le-picker-toolbar">
        <div className="le-layouts">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className="min-h-9!"
              aria-pressed={!q && category === c}
              onClick={() => {
                setQuery("");
                setCategory(c);
              }}
            >
              {c === SERVER_TAB ? `${SERVER_TAB} (${serverTemplates.length})` : c}
            </button>
          ))}
        </div>
        <label className="le-picker-search">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск макета…"
            aria-label="Поиск макета"
          />
        </label>
      </div>
      {filtered.length === 0 && filteredServer.length === 0 ? (
        <p className="le-hint" style={{ padding: "24px 0", textAlign: "center" }}>
          По запросу «{query}» макетов не найдено.
        </p>
      ) : (
        <div className="le-picker">
          {filteredServer.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onPickServerTemplate?.(tpl)}
              aria-label={tpl.name}
            >
              <div className="le-sample" aria-hidden="true">
                <ServerTemplatePreview slide={tpl.slide} />
              </div>
              <strong>
                {tpl.name}
                <span className="le-source-badge">{tpl.category}</span>
              </strong>
              <small>{tpl.description}</small>
            </button>
          ))}
          {groups.map(({ title, items }) => (
            <Fragment key={title ?? "all"}>
              {title && <h3 className="col-span-full mt-2 first:mt-0 text-[15px] font-bold">{title}</h3>}
              {items.map(({ sample, layout, kind, label, description }) => {
            const isCurrent = mode === "replace" && currentLayout === layout && currentKind === kind;
            return (
              <button
                key={layout + (kind || "")}
                type="button"
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => onPick(layout, kind)}
                aria-label={label}
              >
                <div className="le-sample" aria-hidden="true">
                  {design && usesHandoff({ ...sample, design }) ? (
                    <HandoffSlide design={design} slide={sample} stepIndex={0} staticFrame />
                  ) : (
                    <LayoutWireframe layout={layout} kind={kind} />
                  )}
                </div>
                <strong>
                  {label}
                  {isCurrent && <span className="le-current-badge text-xs!">Текущий</span>}
                </strong>
                <small>{description}</small>
              </button>
            );
          })}
            </Fragment>
          ))}
        </div>
      )}
    </EditorDialog>
  );
}
