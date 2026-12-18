import { useEffect, useMemo, useRef, useState } from "react";
import { FileJson, FileUp, FolderInput, Layers, Search, Upload } from "lucide-react";
import {
  MOOD_THEME_LIST,
  localDraftProjectSchema,
  toStudioDeck,
  type DeckSummary,
  type PollConfig,
  type Product,
  type QuizConfig,
  type Slide,
  type ThemeId
} from "@annual/shared";
import { EditorDialog } from "../local/EditorDialog";

export interface SectionImportPayload {
  title: string;
  productId: string | null;
  newProduct?: { name: string; tagline?: string; themeId?: ThemeId; slotDurationSec?: number };
  sourceDeckId?: string;
  slides?: Slide[];
  polls?: Record<string, PollConfig>;
  quizzes?: Record<string, QuizConfig>;
}

interface SectionImportModalProps {
  open: boolean;
  deckId: string;
  products: Product[];
  initialTargetSection?: string;
  authHeaders: Record<string, string>;
  onClose: () => void;
  onOpenPptx: (targetSection: string) => void;
  onImport: (payload: SectionImportPayload) => Promise<void>;
}

interface ParsedFilePreview {
  title: string;
  isLocalProject: boolean;
  localProject?: ReturnType<typeof localDraftProjectSchema.parse>;
  slides: Slide[];
  polls: Record<string, PollConfig>;
  quizzes: Record<string, QuizConfig>;
}

export function SectionImportModal({
  open,
  deckId,
  products,
  initialTargetSection,
  authHeaders,
  onClose,
  onOpenPptx,
  onImport
}: SectionImportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sourceTab, setSourceTab] = useState<"file" | "deck">("file");
  const [targetSection, setTargetSection] = useState<string>("__new__");
  const [newSectionName, setNewSectionName] = useState("");
  const [newSectionTheme, setNewSectionTheme] = useState<ThemeId>("aurora-gold");
  const [includeNotes, setIncludeNotes] = useState(true);

  const [parsedFile, setParsedFile] = useState<ParsedFilePreview | null>(null);
  const [decksList, setDecksList] = useState<DeckSummary[]>([]);
  const [decksLoading, setDecksLoading] = useState(false);
  const [deckSearch, setDeckSearch] = useState("");
  const [selectedSourceDeckId, setSelectedSourceDeckId] = useState<string>("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTargetSection(initialTargetSection || "__new__");
    setParsedFile(null);
    setSelectedSourceDeckId("");
    setNewSectionName("");
    setDeckSearch("");

    let alive = true;
    setDecksLoading(true);
    fetch("/api/studio/decks", { headers: authHeaders, cache: "no-store" })
      .then((r) => r.json())
      .then((data: { decks?: DeckSummary[] }) => {
        if (!alive || !Array.isArray(data.decks)) return;
        setDecksList(data.decks.filter((d) => d.id !== deckId));
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setDecksLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, deckId, initialTargetSection, authHeaders]);

  const filteredDecks = useMemo(() => {
    const q = deckSearch.trim().toLowerCase();
    return decksList.filter(
      (d) =>
        !q ||
        d.title.toLowerCase().includes(q) ||
        d.ownerLogin.toLowerCase().includes(q)
    );
  }, [decksList, deckSearch]);

  const selectedSourceDeck = useMemo(
    () => decksList.find((d) => d.id === selectedSourceDeckId),
    [decksList, selectedSourceDeckId]
  );

  if (!open) return null;

  const handleJsonFile = async (file: File) => {
    setError(null);
    if (file.size > 65 * 1024 * 1024) {
      setError("Выберите файл JSON размером до 65 МБ.");
      return;
    }
    try {
      const raw = JSON.parse(await file.text()) as Record<string, unknown>;
      if (raw && raw.format === "cuestage-local-1") {
        const project = localDraftProjectSchema.parse(raw);
        const converted = toStudioDeck(project, includeNotes, true);
        setParsedFile({
          title: project.title || file.name.replace(/\.(cue\.)?json$/i, ""),
          isLocalProject: true,
          localProject: project,
          slides: converted.slides,
          polls: converted.polls,
          quizzes: converted.quizzes
        });
        if (!newSectionName.trim() && project.title) {
          setNewSectionName(project.title.slice(0, 60));
        }
        return;
      }

      if (
        !raw ||
        !Array.isArray(raw.slides) ||
        raw.slides.length === 0 ||
        raw.slides.some((s: unknown) => typeof s !== "object" || !s || !("layout" in s) || !("data" in s))
      ) {
        setError("Некорректный формат. Выберите файл .cue.json или экспортированную презентацию Studio (.json).");
        return;
      }

      const slides = raw.slides as Slide[];
      const polls =
        raw.polls && typeof raw.polls === "object" && !Array.isArray(raw.polls)
          ? (raw.polls as Record<string, PollConfig>)
          : {};
      const quizzes =
        raw.quizzes && typeof raw.quizzes === "object" && !Array.isArray(raw.quizzes)
          ? (raw.quizzes as Record<string, QuizConfig>)
          : {};
      const title =
        typeof raw.title === "string" && raw.title.trim()
          ? raw.title.trim()
          : file.name.replace(/\.(cue\.)?json$/i, "");

      setParsedFile({
        title,
        isLocalProject: false,
        slides,
        polls,
        quizzes
      });
      if (!newSectionName.trim() && title) {
        setNewSectionName(title.slice(0, 60));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось прочитать файл презентации.");
    }
  };

  const canSubmit =
    !busy &&
    (sourceTab === "file" ? Boolean(parsedFile && parsedFile.slides.length > 0) : Boolean(selectedSourceDeckId));

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setError(null);
    setBusy(true);
    try {
      const productId =
        targetSection === "__new__" || targetSection === "__general__" ? null : targetSection;
      const fallbackTitle =
        sourceTab === "file"
          ? parsedFile?.title || "Импорт из файла"
          : selectedSourceDeck?.title || "Импорт из Studio";
      const newProduct =
        targetSection === "__new__"
          ? {
              name: (newSectionName.trim() || fallbackTitle).slice(0, 60),
              tagline: "Импортированный раздел",
              themeId: newSectionTheme,
              slotDurationSec: 480
            }
          : undefined;

      if (sourceTab === "file" && parsedFile) {
        let slides = parsedFile.slides;
        let polls = parsedFile.polls;
        let quizzes = parsedFile.quizzes;
        if (parsedFile.isLocalProject && parsedFile.localProject) {
          const converted = toStudioDeck(parsedFile.localProject, includeNotes, true);
          slides = converted.slides;
          polls = converted.polls;
          quizzes = converted.quizzes;
        }
        await onImport({
          title: parsedFile.title,
          productId,
          newProduct,
          slides,
          polls,
          quizzes
        });
      } else if (sourceTab === "deck" && selectedSourceDeckId) {
        await onImport({
          title: selectedSourceDeck?.title || "Раздел из Studio",
          productId,
          newProduct,
          sourceDeckId: selectedSourceDeckId
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось импортировать презентацию в раздел.");
    } finally {
      setBusy(false);
    }
  };

  const targetSectionLabel =
    targetSection === "__new__"
      ? `Новый раздел «${newSectionName.trim() || "Без названия"}»`
      : targetSection === "__general__"
        ? "Общие слайды"
        : (() => {
            const p = products.find((x) => x.id === targetSection);
            return p ? `${p.code} · ${p.name}` : "Выбранный раздел";
          })();

  return (
    <EditorDialog
      title="Импорт презентации в раздел"
      close={onClose}
      wide
      busy={busy}
      footer={
        <>
          <button type="button" className="le-button" disabled={busy} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="le-button le-play"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
          >
            {busy ? "Импортируем…" : "Импортировать в раздел"}
          </button>
        </>
      }
    >
      <div className="le-studio-tool space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-white/5 border border-white/10 p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                setSourceTab("file");
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                sourceTab === "file"
                  ? "aurora-accent-gradient text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <FileJson className="w-3.5 h-3.5" /> Из файла (.cue.json / .json)
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab("deck");
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                sourceTab === "deck"
                  ? "aurora-accent-gradient text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <FolderInput className="w-3.5 h-3.5" /> Из другой презентации Studio
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPptx(targetSection);
            }}
            className="text-xs text-amber-300 hover:underline inline-flex items-center gap-1"
          >
            <FileUp className="w-3.5 h-3.5" /> Импорт PowerPoint / PDF →
          </button>
        </div>

        {/* Target section picker */}
        <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div>
            <label className="text-[11px] text-slate-400">Куда импортировать</label>
            <select
              aria-label="Куда импортировать"
              value={targetSection}
              onChange={(e) => setTargetSection(e.target.value)}
              className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="__new__" className="bg-[#0B1121]">+ Новый раздел продукта</option>
              <option value="__general__" className="bg-[#0B1121]">В общие слайды</option>
              {products.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#0B1121]">
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          </div>
          {targetSection === "__new__" && (
            <>
              <div>
                <label className="text-[11px] text-slate-400">Название нового раздела</label>
                <input
                  type="text"
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  placeholder="Например: Продукт Альфа"
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Тема раздела</label>
                <select
                  value={newSectionTheme}
                  onChange={(e) => setNewSectionTheme(e.target.value as ThemeId)}
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                >
                  {MOOD_THEME_LIST.map((t) => (
                    <option key={t.id} value={t.id} className="bg-[#0B1121]">
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        {sourceTab === "file" ? (
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept=".json,.cue.json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleJsonFile(f);
                e.target.value = "";
              }}
            />
            <div className="rounded-xl border border-dashed border-white/20 bg-white/[0.02] p-5 text-center space-y-2.5">
              <Upload className="w-7 h-7 text-amber-300 mx-auto" />
              <div className="text-xs text-slate-200">
                Загрузите локальный проект <code className="text-amber-300">.cue.json</code> или файл презентации Studio <code className="text-amber-300">.json</code>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/15 text-white"
              >
                {parsedFile ? "Выбрать другой файл" : "Выбрать файл JSON"}
              </button>
            </div>

            {parsedFile && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/35 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-white truncate">{parsedFile.title}</strong>
                  <span className="text-emerald-200 shrink-0">
                    {parsedFile.isLocalProject ? "CueStage Local (.cue.json)" : "Studio JSON"}
                  </span>
                </div>
                <div className="text-slate-300 flex flex-wrap gap-3">
                  <span>Слайдов: <strong className="text-white">{parsedFile.slides.length}</strong></span>
                  <span>Опросов: <strong className="text-white">{Object.keys(parsedFile.polls).length}</strong></span>
                  <span>Квизов: <strong className="text-white">{Object.keys(parsedFile.quizzes).length}</strong></span>
                  <span>Назначение: <strong className="text-amber-300">{targetSectionLabel}</strong></span>
                </div>
                {parsedFile.isLocalProject && (
                  <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(e) => setIncludeNotes(e.target.checked)}
                    />
                    <span>Перенести заметки для выступления (суфлёр)</span>
                  </label>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="search"
                value={deckSearch}
                onChange={(e) => setDeckSearch(e.target.value)}
                placeholder="Поиск по названию или владельцу..."
                className="w-full rounded-lg bg-white/5 border border-white/15 pl-8 pr-3 py-1.5 text-xs text-white"
              />
            </div>

            {decksLoading ? (
              <div className="text-xs text-slate-400 py-4 text-center">Загружаем доступные презентации…</div>
            ) : filteredDecks.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">
                Нет других доступных презентаций в Studio.
              </div>
            ) : (
              <div className="max-h-[260px] overflow-y-auto space-y-1.5 pr-1">
                {filteredDecks.map((d) => {
                  const selected = selectedSourceDeckId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSelectedSourceDeckId(d.id);
                        if (!newSectionName.trim()) {
                          setNewSectionName(d.title.slice(0, 60));
                        }
                      }}
                      className={`w-full text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-2 ${
                        selected
                          ? "border-amber-400 bg-amber-500/15 text-white"
                          : "border-white/10 bg-white/[0.02] hover:bg-white/[0.06] text-slate-200"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{d.title}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          @{d.ownerLogin || "команда"} · слайдов: {d.slidesCount}
                        </div>
                      </div>
                      <Layers className="w-4 h-4 text-amber-300 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}

            {selectedSourceDeck && (
              <div className="text-[11px] text-emerald-200">
                Слайды и интерактивы из «{selectedSourceDeck.title}» ({selectedSourceDeck.slidesCount} сл.) будут добавлены в:{" "}
                <strong className="text-white">{targetSectionLabel}</strong>
              </div>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>
    </EditorDialog>
  );
}
