import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  BG_STYLE_OPTIONS,
  MOOD_THEME_LIST,
  MOOD_THEMES,
  QUICK_ACCENT_COLORS,
  createDefaultSlide,
  getSlideMaxStep,
  resolveMoodTheme,
  type BgStyle,
  type BroadcastInfo,
  type CanvasElement,
  type DeckSummary,
  type PollConfig,
  type PresentationSnapshot,
  type Product,
  type PublicPresentationConfig,
  type QuizConfig,
  type Slide,
  type SlideLayout,
  type StudioDeckPayload,
  type StudioSavePayload,
  type StudioStructureOp,
  type ThemeId
} from "@annual/shared";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  Folder,
  FolderPlus,
  Globe,
  Lock,
  LogOut,
  Monitor,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  UserCheck
} from "lucide-react";
import { AiAssistModal } from "../components/AiAssistModal";
import { ArchetypePickerModal } from "../components/ArchetypePickerModal";
import { BroadcastModal } from "../components/BroadcastModal";
import { PptxImportModal } from "../components/PptxImportModal";
import { ShareDeckModal } from "../components/ShareDeckModal";
import { SlideEditorPanel } from "../components/SlideEditorPanel";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";

const STUDIO_LOGIN_STORAGE = "annual_user_login";

function slideTitle(slide: Slide): string {
  if (slide.layout === "chapter") return slide.data.milestone || "Заставка главы";
  if (slide.layout === "quote") return `«${slide.data.quote.slice(0, 34)}…»`;
  if ("headline" in slide.data && slide.data.headline) return slide.data.headline;
  return slide.layout;
}

function normalizeClientLogin(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9а-яё._@-]/g, "")
    .slice(0, 32);
}

export function DeckStudioView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const navigate = useNavigate();

  const [loginInput, setLoginInput] = useState("");
  const [userLogin, setUserLogin] = useState<string>(() => {
    try {
      return localStorage.getItem(STUDIO_LOGIN_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [loginError, setLoginError] = useState<string | null>(null);

  // Workspace list state
  const [decksList, setDecksList] = useState<DeckSummary[]>([]);
  const [listFilter, setListFilter] = useState<"all" | "mine" | "shared" | "public">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [newDeckTitle, setNewDeckTitle] = useState("");
  const [newDeckPublic, setNewDeckPublic] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [shareTargetDeck, setShareTargetDeck] = useState<DeckSummary | null>(null);
  const importJsonRef = useRef<HTMLInputElement>(null);

  // Active editor state (async collaboration, manual save & smart merge)
  const [draft, setDraft] = useState<PublicPresentationConfig | null>(null);
  const [deckMeta, setDeckMeta] = useState<DeckSummary | null>(null);
  const [deckLoading, setDeckLoading] = useState(false);
  const [deckError, setDeckError] = useState<string | null>(null);
  const [selectedSlideId, setSelectedSlideId] = useState<string | null>(null);
  const [selectedCanvasElementId, setSelectedCanvasElementId] = useState<string | null>(null);
  const [previewStep, setPreviewStep] = useState(0);
  const [focusedProductId, setFocusedProductId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const [showPicker, setShowPicker] = useState(false);
  const [pickerTargetProductId, setPickerTargetProductId] = useState<string | null | undefined>(
    undefined
  );
  const [showPptxModal, setShowPptxModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [openPptxAfterCreate, setOpenPptxAfterCreate] = useState(false);

  const [loadedVersion, setLoadedVersion] = useState<number>(1);
  const [remoteVersion, setRemoteVersion] = useState<number>(1);
  const [dirtySlideIds, setDirtySlideIds] = useState<Set<string>>(() => new Set());
  const [deletedSlideIds, setDeletedSlideIds] = useState<Set<string>>(() => new Set());
  const [dirtyProductIds, setDirtyProductIds] = useState<Set<string>>(() => new Set());
  const [deletedProductIds, setDeletedProductIds] = useState<Set<string>>(() => new Set());
  const [metaDirty, setMetaDirty] = useState(false);
  const [structureDirty, setStructureDirty] = useState(false);
  const [interactiveDirty, setInteractiveDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [broadcastModalTarget, setBroadcastModalTarget] = useState<{ id: string; title: string } | null>(null);
  const [editorBroadcastInfo, setEditorBroadcastInfo] = useState<BroadcastInfo | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const clearDirtyState = useCallback(() => {
    setDirtySlideIds(new Set());
    setDeletedSlideIds(new Set());
    setDirtyProductIds(new Set());
    setDeletedProductIds(new Set());
    setMetaDirty(false);
    setStructureDirty(false);
    setInteractiveDirty(false);
  }, []);

  const hasUnsavedChanges = useMemo(
    () =>
      dirtySlideIds.size > 0 ||
      deletedSlideIds.size > 0 ||
      dirtyProductIds.size > 0 ||
      deletedProductIds.size > 0 ||
      metaDirty ||
      structureDirty ||
      interactiveDirty,
    [
      dirtySlideIds,
      deletedSlideIds,
      dirtyProductIds,
      deletedProductIds,
      metaDirty,
      structureDirty,
      interactiveDirty
    ]
  );

  const hasRemoteUpdates = Boolean(deckId && remoteVersion > loadedVersion);

  const authHeaders = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = {};
    if (userLogin) h["x-user-login"] = userLogin;
    return h;
  }, [userLogin]);

  const flashStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 3000);
  }, []);

  const fetchDecksList = useCallback(async () => {
    if (!userLogin) return;
    setListLoading(true);
    try {
      const res = await fetch("/api/studio/decks", { headers: { "x-user-login": userLogin } });
      if (res.ok) {
        const json = (await res.json()) as {
          decks: DeckSummary[];
        };
        setDecksList(json.decks);
      }
    } finally {
      setListLoading(false);
    }
  }, [userLogin]);

  useEffect(() => {
    if (userLogin && !deckId) {
      void fetchDecksList();
    }
  }, [userLogin, deckId, fetchDecksList]);

  const loadStudioDeck = useCallback(
    async (preserveSelection = false) => {
      if (!userLogin || !deckId) return;
      setDeckLoading(true);
      setDeckError(null);
      try {
        const res = await fetch(`/api/studio/decks/${deckId}`, {
          headers: { "x-user-login": userLogin }
        });
        const payload = (await res.json()) as StudioDeckPayload & { error?: string };
        if (!res.ok) {
          throw new Error(payload.error || `Ошибка загрузки (${res.status})`);
        }
        setDraft(payload.deck);
        setDeckMeta(payload.meta);
        setLoadedVersion(payload.version || 1);
        setRemoteVersion(payload.version || 1);
        clearDirtyState();
        setSelectedSlideId((prev) => {
          if (preserveSelection && prev && payload.deck.slides.some((s) => s.id === prev)) {
            return prev;
          }
          return payload.deck.slides[0]?.id ?? null;
        });
        setSelectedCanvasElementId(null);
        setPreviewStep(0);
        if (openPptxAfterCreate) {
          setShowPptxModal(true);
          setOpenPptxAfterCreate(false);
        }
      } catch (err) {
        setDeckError(err instanceof Error ? err.message : "Не удалось открыть презентацию");
      } finally {
        setDeckLoading(false);
      }
    },
    [userLogin, deckId, clearDirtyState, openPptxAfterCreate]
  );

  // Load selected deck when in /studio/:deckId
  useEffect(() => {
    if (!userLogin || !deckId) {
      setDraft(null);
      setDeckMeta(null);
      setDeckError(null);
      setEditorBroadcastInfo(null);
      clearDirtyState();
      return;
    }
    void loadStudioDeck(false);

    fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/broadcast`, {
      headers: { "x-user-login": userLogin }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { broadcast?: BroadcastInfo } | null) => {
        if (json?.broadcast) setEditorBroadcastInfo(json.broadcast);
      })
      .catch(() => undefined);
  }, [userLogin, deckId, loadStudioDeck, clearDirtyState]);

  // Passive version poll every 20s to notify about colleague saves without disrupting work
  useEffect(() => {
    if (!userLogin || !deckId || deckError) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/version`, {
          headers: { "x-user-login": userLogin }
        });
        if (res.ok) {
          const json = (await res.json()) as { version?: number };
          if (typeof json.version === "number") {
            setRemoteVersion(json.version);
          }
        }
      } catch {
        // ignore transient errors
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [userLogin, deckId, deckError]);

  const saveStudioChanges = useCallback(async (): Promise<boolean> => {
    if (!deckId || !draft || !userLogin) return false;
    if (!hasUnsavedChanges) return true;
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload: StudioSavePayload = {
        baseVersion: loadedVersion,
        deck: draft,
        dirtySlideIds: Array.from(dirtySlideIds),
        deletedSlideIds: Array.from(deletedSlideIds),
        dirtyProductIds: Array.from(dirtyProductIds),
        deletedProductIds: Array.from(deletedProductIds),
        metaDirty,
        structureDirty,
        interactiveDirty
      };
      const res = await fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-login": userLogin },
        body: JSON.stringify(payload)
      });
      const json = (await res.json()) as StudioDeckPayload & {
        ok?: boolean;
        mergedWithRemote?: boolean;
        error?: string;
      };
      if (!res.ok || !json.deck) {
        setErrorMsg(json.error || "Не удалось сохранить изменения");
        return false;
      }
      setDraft(json.deck);
      setDeckMeta(json.meta);
      setLoadedVersion(json.version || loadedVersion + 1);
      setRemoteVersion(json.version || loadedVersion + 1);
      clearDirtyState();
      flashStatus(
        json.mergedWithRemote ? "Сохранено (объединено с правками коллег)" : "Изменения сохранены"
      );
      return true;
    } catch {
      setErrorMsg("Ошибка сети при сохранении презентации");
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    deckId,
    draft,
    userLogin,
    hasUnsavedChanges,
    loadedVersion,
    dirtySlideIds,
    deletedSlideIds,
    dirtyProductIds,
    deletedProductIds,
    metaDirty,
    structureDirty,
    interactiveDirty,
    clearDirtyState,
    flashStatus
  ]);

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    if (!deckId || !draft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveStudioChanges();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deckId, draft, saveStudioChanges]);

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    if (!deckId || !hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [deckId, hasUnsavedChanges]);

  const selectedSlideIdx = useMemo(() => {
    if (!draft || draft.slides.length === 0) return 0;
    const idx = selectedSlideId ? draft.slides.findIndex((s) => s.id === selectedSlideId) : 0;
    return idx >= 0 ? idx : 0;
  }, [draft, selectedSlideId]);

  const selectedSlide = draft?.slides[selectedSlideIdx];

  useEffect(() => {
    setPreviewStep(0);
    setSelectedCanvasElementId(null);
  }, [selectedSlide?.id]);

  const previewSnapshot: PresentationSnapshot | null = useMemo(() => {
    if (!draft) return null;
    const pollsState: PresentationSnapshot["interactive"]["polls"] = {};
    for (const [pid, cfg] of Object.entries(draft.polls)) {
      pollsState[pid] = {
        id: pid,
        phase: "open",
        counts: cfg.options.map((_, idx) => (idx === 0 ? 42 : idx === 1 ? 28 : 15)),
        totalVotes: 85
      };
    }
    const quizzesState: PresentationSnapshot["interactive"]["quizzes"] = {};
    for (const [qid, cfg] of Object.entries(draft.quizzes)) {
      quizzesState[qid] = {
        id: qid,
        phase: "open",
        startedAt: Date.now() - 10_000,
        endsAt: Date.now() + 20_000,
        counts: cfg.options.map((_, i) => (i === cfg.correctIndex ? 30 : 8)),
        totalAnswers: 54
      };
    }
    return {
      activeDeckId: draft.id || "studio-preview",
      currentSlideIndex: selectedSlideIdx,
      currentStepIndex: previewStep,
      curtainOpen: true,
      curtainEffect: draft.curtain.effect,
      floorMode: "open",
      manualSpeakerId: null,
      activeSpeakerIds: [],
      connectedSpeakers: [],
      audienceCount: 48,
      updatedAt: Date.now(),
      interactive: {
        activePollId: null,
        polls: pollsState,
        activeQuizId: null,
        quizzes: quizzesState,
        leaderboard: [
          { audienceId: "1", name: "Анна", score: 940, correctCount: 1 },
          { audienceId: "2", name: "Дмитрий", score: 880, correctCount: 1 }
        ],
        qa: [],
        featuredQaId: null,
        reactionsEnabled: true
      }
    };
  }, [draft, selectedSlideIdx, previewStep]);

  const submitLogin = (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeClientLogin(loginInput);
    if (clean.length < 2) {
      setLoginError("Логин должен содержать минимум 2 символа (буквы, цифры, . _ - @)");
      return;
    }
    try {
      localStorage.setItem(STUDIO_LOGIN_STORAGE, clean);
    } catch {
      // ignore
    }
    setLoginError(null);
    setUserLogin(clean);
  };

  const logout = () => {
    try {
      localStorage.removeItem(STUDIO_LOGIN_STORAGE);
    } catch {
      // ignore
    }
    setUserLogin("");
    navigate("/studio");
  };

  // Mark local draft changes for asynchronous explicit Save
  const queueSlidePatch = (slide: Slide) => {
    setDirtySlideIds((prev) => {
      if (prev.has(slide.id)) return prev;
      const next = new Set(prev);
      next.add(slide.id);
      return next;
    });
  };

  const queueProductPatch = (product: Product) => {
    setDirtyProductIds((prev) => {
      if (prev.has(product.id)) return prev;
      const next = new Set(prev);
      next.add(product.id);
      return next;
    });
  };

  const queueMetaPatch = (
    _patch: Partial<
      Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "curtain">
    >
  ) => {
    setMetaDirty(true);
  };

  const queueInteractivePatch = (_kind: "poll" | "quiz", _id: string, _config: PollConfig | QuizConfig) => {
    setInteractiveDirty(true);
  };

  const emitStructureOp = (op: StudioStructureOp) => {
    if (!draft) return;
    setStructureDirty(true);

    setDraft((prev) => {
      if (!prev) return prev;
      const slides = [...prev.slides];
      const products = [...prev.products];
      let polls = prev.polls;
      let quizzes = prev.quizzes;

      if (op.type === "addSlide") {
        if (op.newPoll) {
          polls = { ...polls, [op.newPoll.id]: op.newPoll };
        }
        if (op.newQuiz) {
          quizzes = { ...quizzes, [op.newQuiz.id]: op.newQuiz };
        }
        const afterIdx = op.afterSlideId ? slides.findIndex((s) => s.id === op.afterSlideId) : -1;
        if (afterIdx >= 0) {
          slides.splice(afterIdx + 1, 0, op.slide);
        } else {
          slides.push(op.slide);
        }
        setDirtySlideIds((d) => new Set(d).add(op.slide.id));
        if (op.newPoll || op.newQuiz) setInteractiveDirty(true);
      } else if (op.type === "duplicateSlide") {
        const idx = slides.findIndex((s) => s.id === op.slideId);
        if (idx >= 0) {
          const clone = JSON.parse(JSON.stringify(slides[idx])) as Slide;
          clone.id = op.newSlideId;
          slides.splice(idx + 1, 0, clone);
          setDirtySlideIds((d) => new Set(d).add(op.newSlideId));
        }
      } else if (op.type === "deleteSlide") {
        if (slides.length <= 1) return prev;
        const nextSlides = slides.filter((s) => s.id !== op.slideId);
        setDeletedSlideIds((d) => new Set(d).add(op.slideId));
        setDirtySlideIds((d) => {
          const n = new Set(d);
          n.delete(op.slideId);
          return n;
        });
        setSelectedSlideId((cur) => (cur === op.slideId ? nextSlides[0]?.id ?? null : cur));
        return { ...prev, slides: nextSlides };
      } else if (op.type === "moveSlide") {
        const fromIdx = slides.findIndex((s) => s.id === op.slideId);
        const toIdx = slides.findIndex((s) => s.id === op.targetSlideId);
        if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
          const [moved] = slides.splice(fromIdx, 1);
          slides.splice(toIdx, 0, moved);
        }
      } else if (op.type === "reassignSlide") {
        const idx = slides.findIndex((s) => s.id === op.slideId);
        if (idx >= 0) {
          slides[idx] = { ...slides[idx], productId: op.productId };
          setDirtySlideIds((d) => new Set(d).add(op.slideId));
        }
      } else if (op.type === "addProduct") {
        products.push(op.product);
        slides.push(op.initialSlide);
        setDirtyProductIds((d) => new Set(d).add(op.product.id));
        setDirtySlideIds((d) => new Set(d).add(op.initialSlide.id));
      } else if (op.type === "moveProduct") {
        const idx = products.findIndex((p) => p.id === op.productId);
        const nextIdx = idx + op.direction;
        if (idx >= 0 && nextIdx >= 0 && nextIdx < products.length) {
          const [moved] = products.splice(idx, 1);
          products.splice(nextIdx, 0, moved);
        }
      } else if (op.type === "deleteProduct") {
        const nextProducts = products.filter((p) => p.id !== op.productId);
        const updatedSlides = slides.map((s) => {
          if (s.productId === op.productId) {
            setDirtySlideIds((d) => new Set(d).add(s.id));
            return { ...s, productId: null };
          }
          return s;
        });
        setDeletedProductIds((d) => new Set(d).add(op.productId));
        return { ...prev, products: nextProducts, slides: updatedSlides };
      } else if (op.type === "importSlides") {
        if (op.newProduct) {
          products.push(op.newProduct);
          setDirtyProductIds((d) => new Set(d).add(op.newProduct!.id));
        }
        slides.push(...op.slides);
        setDirtySlideIds((d) => {
          const n = new Set(d);
          op.slides.forEach((s) => n.add(s.id));
          return n;
        });
      }

      return { ...prev, slides, products, polls, quizzes };
    });
  };

  // ---------------- LOGIN GATE ----------------
  if (!userLogin) {
    return (
      <div className="min-h-screen aurora-bg text-slate-50 flex items-center justify-center p-6">
        <form onSubmit={submitLogin} className="aurora-card p-7 w-full max-w-md space-y-4">
          <div className="flex items-center gap-2.5 text-amber-300">
            <UserCheck className="w-5 h-5" />
            <h1 className="text-lg font-bold text-white">Вход в CueStage Studio</h1>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Введите ваш логин (без пароля). Вы сможете создавать новые презентации, импортировать PowerPoint и совместно редактировать проекты, к которым вам выдали доступ коллеги.
          </p>
          {loginError && (
            <div className="p-2.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-xs text-rose-200">
              {loginError}
            </div>
          )}
          <input
            type="text"
            value={loginInput}
            onChange={(e) => setLoginInput(e.target.value)}
            placeholder="Например: alex или maria.k"
            autoFocus
            className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl text-sm font-bold reflect-btn-primary"
            >
              Войти в студию
            </button>
            <Link
              to="/"
              className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/8 text-slate-300 hover:text-white"
            >
              На главную
            </Link>
          </div>
        </form>
      </div>
    );
  }

  // ---------------- WORKSPACE DASHBOARD (/studio) ----------------
  if (!deckId) {
    const createNewDeck = async (cloneFromId?: string, andImportPptx = false) => {
      const title =
        newDeckTitle.trim() ||
        (cloneFromId ? "Копия презентации" : andImportPptx ? "Импорт из PowerPoint" : "Новая презентация");
      const res = await fetch("/api/studio/decks", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ title, cloneFromId, isPublic: newDeckPublic })
      });
      const json = (await res.json()) as { ok?: boolean; deck?: DeckSummary; error?: string };
      if (!res.ok || !json.ok || !json.deck) {
        setErrorMsg(json.error || "Не удалось создать презентацию");
        return;
      }
      setNewDeckTitle("");
      if (andImportPptx) {
        setOpenPptxAfterCreate(true);
      }
      navigate(`/studio/${json.deck.id}`);
    };

    const deleteDeckFromList = async (id: string) => {
      const res = await fetch(`/api/studio/decks/${id}`, {
        method: "DELETE",
        headers: authHeaders
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Не удалось удалить");
        return;
      }
      void fetchDecksList();
    };

    const handleImportJson = async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as Partial<PublicPresentationConfig>;
        const res = await fetch("/api/studio/decks/import-json", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({ config: parsed, isPublic: newDeckPublic })
        });
        if (res.ok) {
          flashStatus("JSON-презентация импортирована!");
          void fetchDecksList();
        }
      } catch {
        setErrorMsg("Не удалось прочитать JSON-файл презентации");
      }
    };

    const filteredDecks = decksList.filter((d) => {
      if (listFilter === "mine" && d.ownerLogin !== userLogin) return false;
      if (listFilter === "shared" && (d.ownerLogin === userLogin || !d.sharedWith.includes(userLogin)))
        return false;
      if (listFilter === "public" && !d.isPublic) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          d.title.toLowerCase().includes(q) ||
          d.subtitle.toLowerCase().includes(q) ||
          d.ownerLogin.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return (
      <div className="min-h-screen aurora-bg text-slate-50 p-4 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-5">
          {/* Workspace Top Header */}
          <header className="aurora-card px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="aurora-pill px-3 py-1 text-xs font-bold uppercase tracking-wider">
                CueStage Studio
              </span>
              <div>
                <h1 className="reflect-heading text-lg font-extrabold">Мои и доступные презентации</h1>
                <p className="text-xs text-slate-400">
                  Независимая работа команды над слайдами · Импорт PPTX/PDF · Отдельное вещание на каждый проект
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-3 py-1.5 rounded-xl bg-white/8 border border-white/15 text-xs text-slate-200 inline-flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-amber-300" />
                <strong>@{userLogin}</strong>
              </span>
              <button
                type="button"
                onClick={logout}
                className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/15 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" /> Сменить логин
              </button>
              <Link
                to="/stage"
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/8 border border-white/15 text-slate-200 hover:bg-white/15 inline-flex items-center gap-1.5"
              >
                <Monitor className="w-3.5 h-3.5" /> Экран
              </Link>
              <Link
                to="/director"
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/8 border border-white/15 text-slate-200 hover:bg-white/15 inline-flex items-center gap-1.5"
              >
                <Radio className="w-3.5 h-3.5" /> Пульт
              </Link>
            </div>
          </header>

          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Create / Import Bar */}
          <section className="aurora-card p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={newDeckTitle}
                onChange={(e) => setNewDeckTitle(e.target.value)}
                placeholder="Название новой презентации..."
                className="flex-1 min-w-[220px] rounded-xl bg-white/5 border border-white/15 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 px-3 py-2 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newDeckPublic}
                  onChange={(e) => setNewDeckPublic(e.target.checked)}
                />
                <span>Открытая для всех</span>
              </label>
              <button
                type="button"
                onClick={() => void createNewDeck(undefined, false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold reflect-btn-primary inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Создать с нуля
              </button>
              <button
                type="button"
                onClick={() => void createNewDeck(undefined, true)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 inline-flex items-center gap-1.5"
              >
                <FileUp className="w-4 h-4" /> Из PowerPoint (.pptx / .pdf)
              </button>
              <input
                ref={importJsonRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportJson(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => importJsonRef.current?.click()}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/8 border border-white/15 text-slate-200 hover:bg-white/15 inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" /> JSON
              </button>
            </div>
          </section>

          {/* Filter Tabs & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
              {(
                [
                  ["all", "Все доступные"],
                  ["mine", "Мои"],
                  ["shared", "Доступны мне"],
                  ["public", "Открытые"]
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setListFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    listFilter === tab
                      ? "aurora-accent-gradient text-slate-950 font-bold"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по названию или владельцу"
                className="w-full rounded-xl bg-white/5 border border-white/15 pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          {/* Decks Grid */}
          {listLoading ? (
            <div className="aurora-card p-10 text-center text-sm text-slate-400">
              Загрузка списка презентаций...
            </div>
          ) : filteredDecks.length === 0 ? (
            <div className="aurora-card p-10 text-center space-y-2">
              <div className="text-sm font-bold text-white">Пока нет подходящих презентаций</div>
              <p className="text-xs text-slate-400">
                Создайте новую презентацию выше или попросите коллегу добавить ваш логин{" "}
                <strong className="text-amber-300">@{userLogin}</strong> в настройки доступа.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredDecks.map((d) => {
                const isLive = Boolean(d.broadcastLive);
                const isOwner = !d.ownerLogin || d.ownerLogin === userLogin;
                return (
                  <div
                    key={d.id}
                    className={`aurora-card p-5 flex flex-col justify-between gap-4 border ${
                      isLive ? "border-emerald-400/50" : "border-white/10"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isLive && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-300 inline-flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              В ЭФИРЕ
                              {typeof d.broadcastAudienceCount === "number" && d.broadcastAudienceCount > 0
                                ? ` · ${d.broadcastAudienceCount} зрит.`
                                : ""}
                            </span>
                          )}
                          {d.isPublic ? (
                            <span className="px-2 py-0.5 rounded-full bg-white/8 text-[10px] text-slate-300 inline-flex items-center gap-1">
                              <Globe className="w-3 h-3 text-sky-300" /> Открытая
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-[10px] text-amber-200 inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" /> По логинам
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400">
                            {d.ownerLogin ? `Владелец: @${d.ownerLogin}` : "Общая"}
                            {d.sharedWith.length > 0 ? ` · +${d.sharedWith.length} коллег` : ""}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular">
                          {d.productsCount} разд. · {d.slidesCount} сл.
                        </span>
                      </div>

                      <div>
                        <h2 className="text-base font-bold text-white truncate">{d.title}</h2>
                        {d.subtitle && (
                          <p className="text-xs text-slate-400 truncate mt-0.5">{d.subtitle}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                      <Link
                        to={`/studio/${d.id}`}
                        className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold reflect-btn-primary text-center"
                      >
                        Открыть редактор
                      </Link>
                      <button
                        type="button"
                        onClick={() => setShareTargetDeck(d)}
                        className="px-3 py-2 rounded-xl text-xs font-semibold bg-white/8 hover:bg-white/15 text-white inline-flex items-center gap-1"
                      >
                        <Share2 className="w-3.5 h-3.5 text-violet-300" /> Доступ
                      </button>
                      <button
                        type="button"
                        onClick={() => setBroadcastModalTarget({ id: d.id, title: d.title })}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
                          isLive
                            ? "bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30"
                            : "bg-white/8 border-white/15 text-slate-200 hover:bg-white/15"
                        }`}
                      >
                        <Radio className="w-3.5 h-3.5" />
                        Вещание
                      </button>
                      <button
                        type="button"
                        title="Дублировать себе"
                        onClick={() => void createNewDeck(d.id)}
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <a
                        href={`/api/studio/decks/${d.id}/export`}
                        onClick={(e) => {
                          e.preventDefault();
                          fetch(`/api/studio/decks/${d.id}/export`, { headers: authHeaders })
                            .then((r) => r.blob())
                            .then((blob) => {
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = `${d.id}.json`;
                              a.click();
                              URL.revokeObjectURL(url);
                            });
                        }}
                        title="Экспорт JSON"
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      {isOwner && !isLive && (
                        <button
                          type="button"
                          title="Удалить презентацию"
                          onClick={() => void deleteDeckFromList(d.id)}
                          className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {shareTargetDeck && (
          <ShareDeckModal
            open={Boolean(shareTargetDeck)}
            meta={shareTargetDeck}
            currentLogin={userLogin}
            authHeaders={authHeaders}
            onClose={() => setShareTargetDeck(null)}
            onUpdated={(updatedMeta) => {
              setShareTargetDeck(updatedMeta);
              setDecksList((prev) => prev.map((x) => (x.id === updatedMeta.id ? updatedMeta : x)));
            }}
          />
        )}

        {broadcastModalTarget && (
          <BroadcastModal
            deckId={broadcastModalTarget.id}
            deckTitle={broadcastModalTarget.title}
            userLogin={userLogin}
            onClose={() => setBroadcastModalTarget(null)}
            onStatusChange={() => {
              void fetchDecksList();
            }}
          />
        )}
      </div>
    );
  }

  // ---------------- COLLABORATIVE EDITOR (/studio/:deckId) ----------------
  if (deckError) {
    return (
      <div className="min-h-screen aurora-bg text-slate-50 flex items-center justify-center p-6">
        <div className="aurora-card p-6 max-w-md text-center space-y-4">
          <h1 className="text-lg font-bold text-rose-300">Нет доступа или ошибка</h1>
          <p className="text-xs text-slate-300">{deckError}</p>
          <div className="flex items-center justify-center gap-2">
            <Link
              to="/studio"
              className="px-4 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950"
            >
              К списку презентаций
            </Link>
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2 rounded-xl text-xs bg-white/8 text-slate-200"
            >
              Сменить логин (@{userLogin})
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (deckLoading || !draft || !previewSnapshot) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center text-slate-300 text-sm">
        Подключаю презентацию для совместной работы...
      </div>
    );
  }

  const activeProductId = selectedSlide?.productId ?? focusedProductId;
  const selectedProduct = activeProductId
    ? draft.products.find((p) => p.id === activeProductId)
    : undefined;

  const generalItems = draft.slides
    .map((slide, globalIdx) => ({ slide, globalIdx }))
    .filter((entry) => entry.slide.productId === null);

  const productGroups = draft.products.map((product) => ({
    product,
    entries: draft.slides
      .map((slide, globalIdx) => ({ slide, globalIdx }))
      .filter((entry) => entry.slide.productId === product.id)
  }));

  const maxStep = getSlideMaxStep(selectedSlide);
  const otherCollaborators: { socketId: string; login: string; color: string; activeSlideId: string | null }[] = [];

  const openPickerFor = (targetProductId?: string | null) => {
    setPickerTargetProductId(targetProductId);
    setShowPicker(true);
  };

  const handleAddSlide = (layout: SlideLayout, kind?: "poll" | "quiz") => {
    const targetProductId =
      pickerTargetProductId !== undefined
        ? pickerTargetProductId
        : selectedSlide?.productId ?? draft.products[0]?.id ?? null;
    const { slide, newPoll, newQuiz } = createDefaultSlide(targetProductId, layout, kind);
    const afterSlideId = pickerTargetProductId === undefined ? selectedSlide?.id ?? null : null;

    if (targetProductId) {
      setCollapsedGroups((prev) => ({ ...prev, [targetProductId]: false }));
      setFocusedProductId(targetProductId);
    } else {
      setCollapsedGroups((prev) => ({ ...prev, __general__: false }));
    }

    setSelectedSlideId(slide.id);
    setShowPicker(false);
    setPickerTargetProductId(undefined);
    emitStructureOp({
      type: "addSlide",
      slide,
      afterSlideId,
      newPoll,
      newQuiz
    });
  };

  const handleAddChapter = () => {
    const nextIdx = draft.products.length + 1;
    const code = String(nextIdx).padStart(2, "0");
    const prodId = `prod-${Math.random().toString(36).slice(2, 7)}`;
    const defaultTheme = MOOD_THEMES["aurora-gold"];
    const newProd: Product = {
      id: prodId,
      index: nextIdx,
      code,
      name: `Раздел ${code}`,
      tagline: "Описание раздела",
      themeId: "aurora-gold",
      slotDurationSec: 480,
      theme: {
        accent: defaultTheme.accent,
        accentText: defaultTheme.accentText,
        accentSoft: defaultTheme.accentSoft,
        accentBorder: defaultTheme.accentBorder,
        accentGlow: defaultTheme.accentGlow,
        accentGlowStrong: defaultTheme.accentGlowStrong
      },
      speakerIds: ["spk-01"]
    };
    const { slide } = createDefaultSlide(prodId, "chapter");
    setFocusedProductId(prodId);
    setSelectedSlideId(slide.id);
    emitStructureOp({ type: "addProduct", product: newProd, initialSlide: slide });
  };

  const handleReloadRemoteDeck = () => {
    if (hasUnsavedChanges) {
      const ok = window.confirm("Есть несохранённые изменения. Загрузить версию коллег и сбросить текущие правки?");
      if (!ok) return;
    }
    void loadStudioDeck(true);
  };

  const updateCanvasElement = (elementId: string, patch: Partial<CanvasElement>) => {
    if (!selectedSlide || selectedSlide.layout !== "canvas") return;
    const updatedSlide: Slide = {
      ...selectedSlide,
      data: {
        ...selectedSlide.data,
        elements: selectedSlide.data.elements.map((el) =>
          el.id === elementId ? { ...el, ...patch } : el
        )
      }
    };
    setDraft({
      ...draft,
      slides: draft.slides.map((s) => (s.id === updatedSlide.id ? updatedSlide : s))
    });
    queueSlidePatch(updatedSlide);
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-50 p-4 space-y-4">
      {/* Studio Top Header */}
      <header className="aurora-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/studio"
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white/8 border border-white/15 text-slate-200 hover:bg-white/15 inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Все презы
          </Link>

          <input
            type="text"
            value={draft.title}
            onChange={(e) => {
              const title = e.target.value;
              setDraft({ ...draft, title });
              queueMetaPatch({ title });
            }}
            className="bg-white/5 border border-white/15 rounded-lg px-3 py-1 text-sm font-bold text-white focus:outline-none focus:border-amber-400"
          />

          <select
            title="Фон презентации по умолчанию"
            value={draft.bgStyle || "glow"}
            onChange={(e) => {
              const bgStyle = e.target.value as BgStyle;
              setDraft({ ...draft, bgStyle });
              queueMetaPatch({ bgStyle });
            }}
            className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-xs text-white"
          >
            {BG_STYLE_OPTIONS.map((b) => (
              <option key={b.id} value={b.id} className="bg-[#0B1121]">
                Фон деки: {b.label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
            <input
              type="checkbox"
              checked={Boolean(draft.zoomCleanMode)}
              onChange={(e) => {
                const zoomCleanMode = e.target.checked;
                setDraft({ ...draft, zoomCleanMode });
                queueMetaPatch({ zoomCleanMode });
              }}
            />
            <span>Zoom-чистый</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200"
            title={`Вы: @${userLogin}`}
          >
            @{userLogin} · v{loadedVersion}
          </span>

          {hasRemoteUpdates && (
            <button
              type="button"
              onClick={handleReloadRemoteDeck}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/20 border border-amber-400/45 text-amber-200 hover:bg-amber-500/30 inline-flex items-center gap-1.5"
              title={`На сервере версия ${remoteVersion}. Нажмите, чтобы загрузить правки коллег.`}
            >
              <RefreshCw className="w-3 h-3" /> Есть правки коллег · Обновить
            </button>
          )}

          {statusMsg && <span className="text-xs text-emerald-300">{statusMsg}</span>}
          {errorMsg && <span className="text-xs text-rose-300">{errorMsg}</span>}

          <button
            type="button"
            onClick={() => setShowAiModal(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-500/20 border border-violet-400/45 text-violet-200 hover:bg-violet-500/30 inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> ИИ-помощник
          </button>

          <button
            type="button"
            onClick={() => setShowPptxModal(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 inline-flex items-center gap-1.5"
          >
            <FileUp className="w-3.5 h-3.5" /> Импорт PPTX/PDF
          </button>

          {deckMeta && (
            <button
              type="button"
              onClick={() => setShareTargetDeck(deckMeta)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/8 border border-white/15 text-slate-200 hover:bg-white/15 inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5 text-violet-300" /> Доступ
            </button>
          )}

          <button
            type="button"
            disabled={saving || !hasUnsavedChanges}
            onClick={() => void saveStudioChanges()}
            title="Сохранить изменения (Ctrl+S)"
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              hasUnsavedChanges
                ? "reflect-btn-primary"
                : "bg-white/8 border border-white/15 text-slate-400"
            }`}
          >
            {hasUnsavedChanges ? <Save className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 text-emerald-400" />}
            {saving ? "Сохранение…" : hasUnsavedChanges ? "Сохранить" : "Сохранено"}
          </button>

          <button
            type="button"
            onClick={() => setBroadcastModalTarget({ id: deckId, title: draft.title })}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
              editorBroadcastInfo?.isLive
                ? "bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30"
                : "bg-white/8 border-white/15 text-white hover:bg-white/15"
            }`}
          >
            {editorBroadcastInfo?.isLive ? (
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            ) : (
              <Radio className="w-3.5 h-3.5 text-violet-300" />
            )}
            Вещание
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT SIDEBAR: Section Settings + Nested Product -> Slides Tree */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="aurora-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Стиль раздела и привязка
              </span>
              <button
                type="button"
                onClick={handleAddChapter}
                className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5" /> + Новый продукт
              </button>
            </div>

            {selectedSlide && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-400 shrink-0">Слайд в разделе:</span>
                <select
                  value={selectedSlide.productId || ""}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    setDraft({
                      ...draft,
                      slides: draft.slides.map((s) =>
                        s.id === selectedSlide.id ? { ...s, productId: val } : s
                      )
                    });
                    if (val) setFocusedProductId(val);
                    emitStructureOp({
                      type: "reassignSlide",
                      slideId: selectedSlide.id,
                      productId: val
                    });
                  }}
                  className="flex-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="" className="bg-[#0B1121]">Общие слайды</option>
                  {draft.products.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0B1121]">
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedProduct && (
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={selectedProduct.name}
                    onChange={(e) => {
                      const updated: Product = { ...selectedProduct, name: e.target.value };
                      setDraft({
                        ...draft,
                        products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                      });
                      queueProductPatch(updated);
                    }}
                    placeholder="Название продукта"
                    className="col-span-9 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-xs font-semibold text-white"
                  />
                  <div className="col-span-3 flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={Math.round((selectedProduct.slotDurationSec ?? 480) / 60)}
                      onChange={(e) => {
                        const mins = Math.max(1, Number(e.target.value) || 8);
                        const updated: Product = {
                          ...selectedProduct,
                          slotDurationSec: mins * 60
                        };
                        setDraft({
                          ...draft,
                          products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                        });
                        queueProductPatch(updated);
                      }}
                      title="Лимит слота (мин)"
                      className="w-full rounded-lg bg-white/5 border border-white/15 px-1.5 py-1 text-[11px] text-amber-300 text-center"
                    />
                    <span className="text-[10px] text-slate-400">м</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    title="Тема раздела"
                    value={selectedProduct.themeId || "aurora-gold"}
                    onChange={(e) => {
                      const themeId = e.target.value as ThemeId;
                      const m = MOOD_THEMES[themeId];
                      const updated: Product = {
                        ...selectedProduct,
                        themeId,
                        theme: {
                          accent: m.accent,
                          accentText: m.accentText,
                          accentSoft: m.accentSoft,
                          accentBorder: m.accentBorder,
                          accentGlow: m.accentGlow,
                          accentGlowStrong: m.accentGlowStrong
                        }
                      };
                      setDraft({
                        ...draft,
                        products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                      });
                      queueProductPatch(updated);
                    }}
                    className="rounded-lg bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-white"
                  >
                    {MOOD_THEME_LIST.map((t) => (
                      <option key={t.id} value={t.id} className="bg-[#0B1121]">
                        {t.name} ({t.polarity === "light" ? "Свет" : "Тёмн"})
                      </option>
                    ))}
                  </select>

                  <select
                    title="Фон раздела"
                    value={selectedProduct.bgStyle || ""}
                    onChange={(e) => {
                      const bgStyle = (e.target.value as BgStyle | "") || undefined;
                      const updated: Product = { ...selectedProduct, bgStyle };
                      setDraft({
                        ...draft,
                        products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                      });
                      queueProductPatch(updated);
                    }}
                    className="rounded-lg bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="" className="bg-[#0B1121]">Фон: по деке</option>
                    {BG_STYLE_OPTIONS.map((b) => (
                      <option key={b.id} value={b.id} className="bg-[#0B1121]">
                        Фон: {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-slate-400">Акцент:</span>
                  {QUICK_ACCENT_COLORS.slice(0, 7).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      title={hex}
                      onClick={() => {
                        const updated: Product = { ...selectedProduct, accentOverride: hex };
                        setDraft({
                          ...draft,
                          products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                        });
                        queueProductPatch(updated);
                      }}
                      className={`w-4 h-4 rounded-full border transition ${
                        selectedProduct.accentOverride?.toLowerCase() === hex.toLowerCase()
                          ? "border-white scale-110 ring-1 ring-white/60"
                          : "border-white/25 hover:scale-110"
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="color"
                    title="Свой цвет акцента раздела"
                    value={
                      selectedProduct.accentOverride ||
                      resolveMoodTheme(selectedProduct.themeId, selectedProduct.theme).accent
                    }
                    onChange={(e) => {
                      const updated: Product = {
                        ...selectedProduct,
                        accentOverride: e.target.value
                      };
                      setDraft({
                        ...draft,
                        products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                      });
                      queueProductPatch(updated);
                    }}
                    className="w-5 h-5 rounded bg-transparent border border-white/20 cursor-pointer p-0"
                  />
                  {selectedProduct.accentOverride && (
                    <button
                      type="button"
                      onClick={() => {
                        const updated: Product = { ...selectedProduct, accentOverride: undefined };
                        setDraft({
                          ...draft,
                          products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                        });
                        queueProductPatch(updated);
                      }}
                      className="text-[10px] text-slate-400 hover:text-white underline ml-auto"
                    >
                      Сброс
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Nested Product -> Slides Tree */}
          <div className="aurora-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Структура ({draft.products.length} разд. · {draft.slides.length} сл.)
              </span>
              <button
                type="button"
                onClick={() => openPickerFor(undefined)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold aurora-accent-gradient text-slate-950"
              >
                <Plus className="w-3.5 h-3.5" /> Слайд
              </button>
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {/* General Slides Folder */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] overflow-hidden">
                <div className="px-2.5 py-2 flex items-center justify-between gap-2 bg-white/[0.03]">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, __general__: !prev.__general__ }))
                    }
                    className="flex items-center gap-1.5 text-left min-w-0 flex-1"
                  >
                    {collapsedGroups.__general__ ? (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <Folder className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="text-xs font-bold text-slate-200 truncate">Общие слайды</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                      {generalItems.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    title="Добавить общий слайд"
                    onClick={() => openPickerFor(null)}
                    className="p-1 rounded-md text-amber-300 hover:bg-white/10"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {!collapsedGroups.__general__ && (
                  <div className="p-1.5 pl-3 ml-2.5 border-l border-white/15 space-y-1">
                    {generalItems.length === 0 ? (
                      <div className="text-[11px] text-slate-500 px-2 py-1">Нет общих слайдов</div>
                    ) : (
                      generalItems.map(({ slide: s }, localIdx) => {
                        const active = s.id === selectedSlide?.id;
                        const viewers = otherCollaborators.filter((c) => c.activeSlideId === s.id);
                        return (
                          <div
                            key={s.id}
                            className={`px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-1 ${
                              active
                                ? "bg-amber-500/18 border-amber-400"
                                : "border-transparent bg-white/[0.02] hover:bg-white/[0.06]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedSlideId(s.id)}
                              className="flex-1 text-left min-w-0"
                            >
                              <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                <span className="truncate">
                                  {localIdx + 1}. {slideTitle(s)}
                                </span>
                                {viewers.map((v) => (
                                  <span
                                    key={v.socketId}
                                    title={`@${v.login}`}
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: v.color }}
                                  />
                                ))}
                              </div>
                              <div className="text-[10px] text-slate-400 uppercase">{s.layout}</div>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={localIdx === 0}
                                onClick={() =>
                                  emitStructureOp({
                                    type: "moveSlide",
                                    slideId: s.id,
                                    targetSlideId: generalItems[localIdx - 1].slide.id
                                  })
                                }
                                className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={localIdx === generalItems.length - 1}
                                onClick={() =>
                                  emitStructureOp({
                                    type: "moveSlide",
                                    slideId: s.id,
                                    targetSlideId: generalItems[localIdx + 1].slide.id
                                  })
                                }
                                className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const newId = `${s.id}-c-${Math.random().toString(36).slice(2, 5)}`;
                                  setSelectedSlideId(newId);
                                  emitStructureOp({
                                    type: "duplicateSlide",
                                    slideId: s.id,
                                    newSlideId: newId
                                  });
                                }}
                                className="p-1 text-slate-400 hover:text-white"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={draft.slides.length <= 1}
                                onClick={() => emitStructureOp({ type: "deleteSlide", slideId: s.id })}
                                className="p-1 text-slate-400 hover:text-rose-300 disabled:opacity-25"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Nested Product Folders */}
              {productGroups.map(({ product, entries }, pIdx) => {
                const isCollapsed = Boolean(collapsedGroups[product.id]);
                const resolvedAccent = resolveMoodTheme(
                  product.themeId,
                  product.theme,
                  product.accentOverride
                ).accent;
                const isProductActive = selectedProduct?.id === product.id;

                return (
                  <div
                    key={product.id}
                    className={`rounded-xl border overflow-hidden transition ${
                      isProductActive
                        ? "border-white/25 bg-white/[0.06]"
                        : "border-white/10 bg-white/[0.03]"
                    }`}
                  >
                    <div
                      className="px-2.5 py-2 flex items-center justify-between gap-1.5 bg-white/[0.03]"
                      style={{ borderLeft: `4px solid ${resolvedAccent}` }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFocusedProductId(product.id);
                          setCollapsedGroups((prev) => ({
                            ...prev,
                            [product.id]: !prev[product.id]
                          }));
                        }}
                        className="flex items-center gap-1.5 text-left min-w-0 flex-1"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: resolvedAccent }}
                        />
                        <span className="text-xs font-bold text-white truncate">
                          {product.code} · {product.name}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-300 shrink-0">
                          {entries.length}
                        </span>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          title={`Добавить слайд в ${product.name}`}
                          onClick={() => openPickerFor(product.id)}
                          className="p-1 rounded text-amber-300 hover:bg-white/10"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Поднять раздел"
                          disabled={pIdx === 0}
                          onClick={() =>
                            emitStructureOp({
                              type: "moveProduct",
                              productId: product.id,
                              direction: -1
                            })
                          }
                          className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Опустить раздел"
                          disabled={pIdx === productGroups.length - 1}
                          onClick={() =>
                            emitStructureOp({
                              type: "moveProduct",
                              productId: product.id,
                              direction: 1
                            })
                          }
                          className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Удалить раздел"
                          onClick={() =>
                            emitStructureOp({ type: "deleteProduct", productId: product.id })
                          }
                          className="p-1 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div
                        className="p-1.5 pl-3 ml-2.5 border-l-2 space-y-1"
                        style={{ borderLeftColor: resolvedAccent }}
                      >
                        {entries.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => openPickerFor(product.id)}
                            className="w-full text-left text-[11px] text-amber-300/80 hover:text-amber-200 px-2 py-1"
                          >
                            + Добавить первый слайд в раздел
                          </button>
                        ) : (
                          entries.map(({ slide: s }, localIdx) => {
                            const active = s.id === selectedSlide?.id;
                            const viewers = otherCollaborators.filter(
                              (c) => c.activeSlideId === s.id
                            );
                            return (
                              <div
                                key={s.id}
                                className={`px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-1 ${
                                  active
                                    ? "bg-amber-500/18 border-amber-400"
                                    : "border-transparent bg-white/[0.02] hover:bg-white/[0.06]"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedSlideId(s.id)}
                                  className="flex-1 text-left min-w-0"
                                >
                                  <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                    <span className="truncate">
                                      {localIdx + 1}. {slideTitle(s)}
                                    </span>
                                    {viewers.map((v) => (
                                      <span
                                        key={v.socketId}
                                        title={`Сейчас на этом слайде: @${v.login}`}
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: v.color }}
                                      />
                                    ))}
                                  </div>
                                  <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1.5">
                                    <span>{s.layout}</span>
                                    {(s.themeOverride || s.accentOverride || s.bgStyle) && (
                                      <span className="text-amber-300">• стиль</span>
                                    )}
                                  </div>
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={localIdx === 0}
                                    onClick={() =>
                                      emitStructureOp({
                                        type: "moveSlide",
                                        slideId: s.id,
                                        targetSlideId: entries[localIdx - 1].slide.id
                                      })
                                    }
                                    className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={localIdx === entries.length - 1}
                                    onClick={() =>
                                      emitStructureOp({
                                        type: "moveSlide",
                                        slideId: s.id,
                                        targetSlideId: entries[localIdx + 1].slide.id
                                      })
                                    }
                                    className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const newId = `${s.id}-c-${Math.random().toString(36).slice(2, 5)}`;
                                      setSelectedSlideId(newId);
                                      emitStructureOp({
                                        type: "duplicateSlide",
                                        slideId: s.id,
                                        newSlideId: newId
                                      });
                                    }}
                                    className="p-1 text-slate-400 hover:text-white"
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={draft.slides.length <= 1}
                                    onClick={() =>
                                      emitStructureOp({ type: "deleteSlide", slideId: s.id })
                                    }
                                    className="p-1 text-slate-400 hover:text-rose-300 disabled:opacity-25"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* CENTER + RIGHT: Live 16:9 Stage Preview + Step Scrubber + Editor */}
        <section className="lg:col-span-8 space-y-4">
          <div className="aurora-card overflow-hidden">
            <StageCanvas
              deck={draft}
              snapshot={previewSnapshot}
              overrideSlide={selectedSlide}
              overrideStepIndex={previewStep}
              enableCurtain={false}
            >
              <SlideRenderer
                deck={draft}
                snapshot={previewSnapshot}
                overrideSlide={selectedSlide}
                overrideStepIndex={previewStep}
                canvasInteractive={selectedSlide?.layout === "canvas" && !selectedSlide.data.fullBleed}
                selectedCanvasElementId={selectedCanvasElementId}
                onSelectCanvasElement={setSelectedCanvasElementId}
                onUpdateCanvasElement={updateCanvasElement}
              />
            </StageCanvas>
          </div>

          {maxStep > 0 && (
            <div className="aurora-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-300">
                Предпросмотр микро-шагов (прожектор / зум / переключатель):
              </span>
              <div className="flex items-center gap-1.5">
                {Array.from({ length: maxStep + 1 }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPreviewStep(i)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                      previewStep === i
                        ? "aurora-accent-gradient text-slate-950"
                        : "bg-white/5 border border-white/15 text-slate-300 hover:text-white"
                    }`}
                  >
                    {i === 0 ? "Обзор" : `Шаг ${i}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedSlide && (
            <SlideEditorPanel
              slide={selectedSlide}
              authHeaders={authHeaders}
              polls={draft.polls}
              quizzes={draft.quizzes}
              selectedCanvasElementId={selectedCanvasElementId}
              onSelectCanvasElement={setSelectedCanvasElementId}
              onChangeSlide={(updater) => {
                const updated = updater(selectedSlide);
                setDraft({
                  ...draft,
                  slides: draft.slides.map((s) => (s.id === selectedSlide.id ? updated : s))
                });
                queueSlidePatch(updated);
              }}
              onChangePoll={(pollId, updater) => {
                const cur = draft.polls[pollId];
                if (!cur) return;
                const updated = updater(cur);
                setDraft({
                  ...draft,
                  polls: { ...draft.polls, [pollId]: updated }
                });
                queueInteractivePatch("poll", pollId, updated);
              }}
              onChangeQuiz={(quizId, updater) => {
                const cur = draft.quizzes[quizId];
                if (!cur) return;
                const updated = updater(cur);
                setDraft({
                  ...draft,
                  quizzes: { ...draft.quizzes, [quizId]: updated }
                });
                queueInteractivePatch("quiz", quizId, updated);
              }}
            />
          )}
        </section>
      </div>

      <ArchetypePickerModal
        open={showPicker}
        onClose={() => setShowPicker(false)}
        onPick={handleAddSlide}
      />

      {deckMeta && (
        <ShareDeckModal
          open={Boolean(shareTargetDeck)}
          meta={deckMeta}
          currentLogin={userLogin}
          authHeaders={authHeaders}
          onClose={() => setShareTargetDeck(null)}
          onUpdated={(updatedMeta) => {
            setDeckMeta(updatedMeta);
            setShareTargetDeck(updatedMeta);
          }}
        />
      )}

      <PptxImportModal
        open={showPptxModal}
        products={draft.products}
        authHeaders={authHeaders}
        onClose={() => setShowPptxModal(false)}
        onImport={({ productId, newProduct, slides }) => {
          if (slides[0]) setSelectedSlideId(slides[0].id);
          if (newProduct) {
            setFocusedProductId(newProduct.id);
            setCollapsedGroups((prev) => ({ ...prev, [newProduct.id]: false }));
          } else if (productId) {
            setFocusedProductId(productId);
            setCollapsedGroups((prev) => ({ ...prev, [productId]: false }));
          }
          emitStructureOp({
            type: "importSlides",
            productId,
            newProduct,
            slides
          });
          flashStatus(`Импортировано ${slides.length} сл.!`);
        }}
      />

      <AiAssistModal
        open={showAiModal}
        currentSlide={selectedSlide ?? null}
        products={draft.products}
        activeProductId={focusedProductId ?? selectedSlide?.productId ?? null}
        deckTitle={draft.title}
        authHeaders={authHeaders}
        onClose={() => setShowAiModal(false)}
        onApplySlide={(updated) => {
          setDraft({
            ...draft,
            slides: draft.slides.map((s) => (s.id === updated.id ? updated : s))
          });
          queueSlidePatch(updated);
          flashStatus("Слайд обновлён с помощью ИИ");
        }}
        onInsertSlides={({ productId, slides }) => {
          if (slides[0]) setSelectedSlideId(slides[0].id);
          if (productId) {
            setFocusedProductId(productId);
            setCollapsedGroups((prev) => ({ ...prev, [productId]: false }));
          }
          emitStructureOp({
            type: "importSlides",
            productId,
            slides
          });
          flashStatus(`ИИ добавил ${slides.length} сл.`);
        }}
      />

      {broadcastModalTarget && (
        <BroadcastModal
          deckId={broadcastModalTarget.id}
          deckTitle={broadcastModalTarget.title}
          userLogin={userLogin}
          onClose={() => setBroadcastModalTarget(null)}
          onEnsureSaved={saveStudioChanges}
          onStatusChange={(info) => setEditorBroadcastInfo(info)}
        />
      )}
    </div>
  );
}
