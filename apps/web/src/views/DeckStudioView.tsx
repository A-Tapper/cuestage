import { sectionOrdinal } from "../handoff/HandoffParts";
import { previewActivities, previewPhases, type PreviewPhase } from "../interactive/preview";
import { slideTitle } from "../interactive/Filmstrip";
import { ImageUploader } from "../components/ImageUploader";
import { HandoffSlide, usesHandoff } from "../handoff/HandoffSlide";

import { EditorDialog } from "../local/EditorDialog";
import { Logo } from "../team/Logo";
import { StudioStyleButton } from "../local/StylePicker";
import { hasAppearanceOverride } from "../design-system/stageAppearance";
import { ExportButton } from "../local/FileActions";
import { StudioDashboard } from "../team/StudioDashboard";
import { downloadFile, useTeam } from "../team/api";
import { PackageReview } from "../components/PackageReview";
import { VersionHistory } from "../components/VersionHistory";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  currentCanvas,
  duplicateSlide,
  currentSlide,
  BG_STYLE_OPTIONS,
  MOOD_THEME_LIST,
  SLIDE_ARCHETYPES,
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
  ExternalLink,
  FileUp,
  Folder,
  FolderInput,
  FolderPlus,
  Globe,
  GripVertical,
  HelpCircle,
  History,
  Keyboard,
  LayoutTemplate,
  Lock,
  LogOut,
  Monitor,
  MoreHorizontal,
  Palette,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  Redo2,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
  X
} from "lucide-react";
import { AiAssistModal } from "../components/AiAssistModal";
import { convertSlideLayout } from "../utils/convertSlideLayout";
import { ArchetypePickerModal, type ServerSlideTemplate } from "../components/ArchetypePickerModal";
import { BroadcastModal } from "../components/BroadcastModal";
import { PptxImportModal } from "../components/PptxImportModal";
import { SectionImportModal, type SectionImportPayload } from "../components/SectionImportModal";
import { ShareDeckModal } from "../components/ShareDeckModal";
import { SlideEditorPanel } from "../components/SlideEditorPanel";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";

const STUDIO_LOGIN_STORAGE = "annual_user_login";

function StudioMini({deck, index, snapshot}: {deck: PublicPresentationConfig; index: number; snapshot: PresentationSnapshot}){
  const slide = deck.slides[index];
  if (slide.layout === "interactive") return <div className="le-studio-mini" aria-hidden="true" inert>
    <StageCanvas thumbnail deck={deck} snapshot={snapshot} overrideSlide={slide} enableCurtain={false}>
      <SlideRenderer deck={deck} snapshot={snapshot} overrideSlide={slide} animate={false} />
    </StageCanvas>
  </div>;
  if(!slide.design || !usesHandoff(slide))return null;
  return <div className="le-studio-mini" aria-hidden="true">
    <HandoffSlide slide={slide} design={slide.design}
      ordinal={slide.designLayout === "section" ? sectionOrdinal(deck.slides, index) : undefined} staticFrame stepIndex={0}/>
  </div>
}

function slideLabel(slide: Slide) {
  return SLIDE_ARCHETYPES.find(a => a.layout === slide.layout &&
    (slide.layout !== "interactive" || a.kind === slide.data.interactiveType))?.label ?? slide.layout;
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

  const team = useTeam();
  const [loginInput, setLoginInput] = useState("");
  const [userLogin, setUserLogin] = useState<string>(() => {
    try {
      return team.user?.login || localStorage.getItem(STUDIO_LOGIN_STORAGE) || "";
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
  const [listLoading, setListLoading] = useState(true);
  const [listError,setListError]=useState("");
  const [leaveTo,setLeaveTo]=useState("");
  const latestList=useRef(0);
  const latestDeck=useRef(0);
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
  const [previewPhase, setPreviewPhase] = useState<PreviewPhase>("idle");
  const [focusedProductId, setFocusedProductId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const [showPicker, setShowPicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<"add" | "replace">("add");
  const [pickerInitialCategory, setPickerInitialCategory] = useState<string | undefined>(undefined);
  const [serverTemplates, setServerTemplates] = useState<ServerSlideTemplate[]>([]);
  const [pickerTargetProductId, setPickerTargetProductId] = useState<string | null | undefined>(
    undefined
  );
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [pinnedPreview, setPinnedPreview] = useState(() => {
    try { return localStorage.getItem("cuestage_pin_preview") !== "0"; } catch { return true; }
  });
  const [sectionSettingsOpen, setSectionSettingsOpen] = useState(false);
  const [quickStartDismissed, setQuickStartDismissed] = useState(false);
  const sectionSettingsRef = useRef<HTMLDetailsElement>(null);
  const [outline, setOutline] = useState(false);
  const [showPptxModal, setShowPptxModal] = useState(false);
  const [pptxTargetSection, setPptxTargetSection] = useState<string>("__new__");
  const [showSectionImportModal, setShowSectionImportModal] = useState(false);
  const [sectionImportTarget, setSectionImportTarget] = useState<string>("__new__");
  const [showAiModal, setShowAiModal] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showImportMenu, setShowImportMenu] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const importMenuRef = useRef<HTMLDivElement>(null);
  const packageInputRef = useRef<HTMLInputElement>(null);
  const [packageFile, setPackageFile] = useState<File>();
  const [showHistory, setShowHistory] = useState(false);
  const [rehearsing, setRehearsing] = useState(false);
  const [rehearsalStep, setRehearsalStep] = useState(0);
  const [autosaveEnabled, setAutosaveEnabled] = useState(() => {
    try { return localStorage.getItem("cuestage_autosave") === "1"; } catch { return false; }
  });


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
  const savingRef = useRef(false);
  const [broadcastModalTarget, setBroadcastModalTarget] = useState<{ id: string; title: string } | null>(null);
  const [editorBroadcastInfo, setEditorBroadcastInfo] = useState<BroadcastInfo | null>(null);
  const [styleOpenReq, setStyleOpenReq] = useState<{ scope: "one" | "section" | "all"; productId?: string | null; nonce: number } | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveConflict, setSaveConflict] = useState(false);

  const [dragSlideId, setDragSlideId] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const historyRef = useRef<{
    past: Array<{ draft: PublicPresentationConfig; selectedSlideId: string | null }>;
    future: Array<{ draft: PublicPresentationConfig; selectedSlideId: string | null }>;
    lastGroupKey: string;
    lastAt: number;
  }>({ past: [], future: [], lastGroupKey: "", lastAt: 0 });
  const savedBaselineRef = useRef<PublicPresentationConfig | null>(null);
  const draftRef = useRef<PublicPresentationConfig | null>(null);
  const selectedSlideIdRef = useRef<string | null>(null);
  draftRef.current = draft;
  selectedSlideIdRef.current = selectedSlideId;

  const resetHistory = useCallback((baseline: PublicPresentationConfig | null) => {
    historyRef.current = { past: [], future: [], lastGroupKey: "", lastAt: 0 };
    savedBaselineRef.current = baseline ? structuredClone(baseline) : null;
    setHistoryVersion((v) => v + 1);
  }, []);

  const pushHistory = useCallback((groupKey?: string) => {
    const cur = draftRef.current;
    if (!cur) return;
    const now = performance.now();
    const h = historyRef.current;
    if (groupKey && h.lastGroupKey === groupKey && now - h.lastAt < 900) {
      h.lastAt = now;
      return;
    }
    h.past = [...h.past.slice(-39), { draft: structuredClone(cur), selectedSlideId: selectedSlideIdRef.current }];
    h.future = [];
    h.lastGroupKey = groupKey ?? "";
    h.lastAt = groupKey ? now : 0;
    setHistoryVersion((v) => v + 1);
  }, []);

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
    if(!userLogin) return;
    const request=++latestList.current;
    setListLoading(true);
    try {
      const res=await fetch("/api/studio/decks",{headers:authHeaders,cache:"no-store"});
      const data=await res.json();
      if(!res.ok || !Array.isArray(data.decks))throw new Error(data.error||"Не удалось загрузить презентации.");
      if(request!==latestList.current)return;
      setDecksList(data.decks);
      setListError("");
    }catch(e){
      if(request===latestList.current)setListError(e instanceof Error ? e.message : "Не удалось загрузить презентации.");
    }finally{ if(request===latestList.current)setListLoading(false); }
  },[userLogin,authHeaders]);
  useEffect(() => {
    if (!showMoreMenu && !showImportMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (showMoreMenu && moreMenuRef.current && target && !moreMenuRef.current.contains(target)) {
        setShowMoreMenu(false);
      }
      if (showImportMenu && importMenuRef.current && target && !importMenuRef.current.contains(target)) {
        setShowImportMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowMoreMenu(false);
        setShowImportMenu(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [showMoreMenu, showImportMenu]);

  useEffect(()=>{
    if (!userLogin || deckId)return;
    void fetchDecksList();
    window.addEventListener("focus",fetchDecksList);
    return ()=>{latestList.current++;window.removeEventListener("focus",fetchDecksList)};
  },[userLogin,deckId,fetchDecksList]);

  const loadStudioDeck = useCallback(
    async (preserveSelection = false) => {
      if (!userLogin || !deckId) return;
      const request=++latestDeck.current;
      setDeckLoading(true);
      setDeckError(null);
      try {
        const res = await fetch(`/api/studio/decks/${deckId}`, {
          headers: { "x-user-login": userLogin }
        });
        const payload = (await res.json()) as StudioDeckPayload & { error?: string };
        if(request!==latestDeck.current)return;
        if (!res.ok) {
          throw new Error(payload.error || `Ошибка загрузки (${res.status})`);
        }
        if(payload.meta.id!==deckId)throw new Error("Выберите презентацию заново из списка Studio.");
        document.title=payload.deck.title+" · Studio";
        setDraft(payload.deck);
        setDeckMeta(payload.meta);
        setLoadedVersion(payload.version || 1);
        setRemoteVersion(payload.version || 1);
        clearDirtyState();
        resetHistory(payload.deck);
        setErrorMsg(null);
        setSaveConflict(false);
        setSelectedSlideId((prev) => {
          if (preserveSelection && prev && payload.deck.slides.some((s) => s.id === prev)) {
            return prev;
          }
          return payload.deck.slides[0]?.id ?? null;
        });
        setSelectedCanvasElementId(null);
        setPreviewStep(0);
      } catch (err) {
        if(request!==latestDeck.current)return;
        setDeckError(err instanceof Error ? err.message : "Не удалось открыть презентацию");
      } finally {
        if(request===latestDeck.current)setDeckLoading(false);
      }
    },
    [userLogin, deckId, clearDirtyState]
  );

  useEffect(() => {
    setOutline(false);
    setShowHistory(false);
    setPackageFile(undefined);
    setFocusedProductId(null);
    setCollapsedGroups({});
  }, [deckId]);

  // Load selected deck when in /studio/:deckId
  useEffect(() => {
    if (!userLogin || !deckId) {
      setDraft(null);
      setDeckMeta(null);
      setDeckError(null);
      setEditorBroadcastInfo(null);
      clearDirtyState();
      resetHistory(null);
      return;
    }
    setBroadcastModalTarget(null);
    setShareTargetDeck(null);
    setEditorBroadcastInfo(null);
    setDraft(null);
    clearDirtyState();
    resetHistory(null);
    let alive=true;
    void loadStudioDeck(false);

    fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/broadcast`, {
      headers: { "x-user-login": userLogin }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { broadcast?: BroadcastInfo } | null) => {
        if (alive && json?.broadcast) setEditorBroadcastInfo(json.broadcast);
      })
      .catch(() => undefined);
    return ()=>{alive=false; latestDeck.current++};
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
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setErrorMsg(null);
    setSaveConflict(false);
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
        if (res.status === 409) setSaveConflict(true);
        setErrorMsg(json.error || "Не удалось сохранить изменения");
        return false;
      }
      setDraft(json.deck);
      setDeckMeta(json.meta);
      setLoadedVersion(json.version || loadedVersion + 1);
      setRemoteVersion(json.version || loadedVersion + 1);
      clearDirtyState();
      savedBaselineRef.current = structuredClone(json.deck);
      flashStatus(
        json.mergedWithRemote ? "Сохранено (объединено с правками коллег)" : "Изменения сохранены"
      );
      return true;
    } catch {
      setErrorMsg("Ошибка сети при сохранении презентации");
      return false;
    } finally {
      savingRef.current = false;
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

  const applyHistory = useCallback(
    (direction: "undo" | "redo") => {
      const cur = draftRef.current;
      if (!cur || saving) return;
      const h = historyRef.current;
      const src = direction === "undo" ? h.past : h.future;
      const dst = direction === "undo" ? h.future : h.past;
      const entry = src.pop();
      if (!entry) return;
      dst.push({ draft: structuredClone(cur), selectedSlideId: selectedSlideIdRef.current });
      h.lastGroupKey = "";
      h.lastAt = 0;

      const restored = entry.draft;
      setDraft(restored);
      setSelectedSlideId(
        entry.selectedSlideId && restored.slides.some((s) => s.id === entry.selectedSlideId)
          ? entry.selectedSlideId
          : restored.slides[0]?.id ?? null
      );

      const base = savedBaselineRef.current;
      const restoredSlideIds = new Set(restored.slides.map((s) => s.id));
      const restoredProductIds = new Set(restored.products.map((p) => p.id));
      setDirtySlideIds(restoredSlideIds);
      setDirtyProductIds(restoredProductIds);
      setDeletedSlideIds(
        base ? new Set(base.slides.filter((s) => !restoredSlideIds.has(s.id)).map((s) => s.id)) : new Set()
      );
      setDeletedProductIds(
        base ? new Set(base.products.filter((p) => !restoredProductIds.has(p.id)).map((p) => p.id)) : new Set()
      );
      setMetaDirty(true);
      setStructureDirty(true);
      setInteractiveDirty(true);
      setHistoryVersion((v) => v + 1);
    },
    [saving]
  );

  // Ctrl+S / Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Ctrl+D shortcuts
  useEffect(() => {
    if (!deckId || !draft) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        void saveStudioChanges();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable=true], dialog") ||
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        applyHistory("undo");
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        applyHistory("redo");
      } else if (key === "d") {
        e.preventDefault();
        const cur = draftRef.current;
        const selId = selectedSlideIdRef.current ?? cur?.slides[0]?.id;
        if (cur && selId) {
          const newId = `${selId}-c-${Math.random().toString(36).slice(2, 5)}`;
          setSelectedSlideId(newId);
          emitStructureOp({ type: "duplicateSlide", slideId: selId, newSlideId: newId });
          flashStatus("Слайд продублирован");
        }
      }
    };
    const onGlobalKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (inField) return;
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
      } else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        const cur = draftRef.current;
        if (!cur || cur.slides.length === 0) return;
        e.preventDefault();
        const idx = Math.max(0, cur.slides.findIndex((s) => s.id === selectedSlideIdRef.current));
        const nextIdx = e.key === "ArrowRight" ? Math.min(cur.slides.length - 1, idx + 1) : Math.max(0, idx - 1);
        setSelectedSlideId(cur.slides[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", onGlobalKey);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onGlobalKey);
    };
  }, [deckId, draft, saveStudioChanges, applyHistory, flashStatus]);

  useEffect(() => {
    if (!deckId) return;
    let alive = true;
    fetch("/api/studio/server-templates", { headers: authHeaders, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { templates: [] }))
      .then((data: { templates?: ServerSlideTemplate[] }) => {
        if (alive && Array.isArray(data.templates)) setServerTemplates(data.templates);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [deckId, authHeaders]);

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

  // Optional debounced autosave (4s)
  useEffect(() => {
    if (!autosaveEnabled || !deckId || !hasUnsavedChanges || saving || saveConflict || showHistory || packageFile) return;
    const t = window.setTimeout(() => {
      void saveStudioChanges();
    }, 4000);
    return () => window.clearTimeout(t);
  }, [autosaveEnabled, deckId, hasUnsavedChanges, saving, saveConflict, draft, saveStudioChanges, showHistory, packageFile]);

  // Fullscreen rehearsal keyboard controls
  useEffect(() => {
    if (!rehearsing || !draft) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setRehearsing(false);
        return;
      }
      const idx = selectedSlideId ? Math.max(0, draft.slides.findIndex((s) => s.id === selectedSlideId)) : 0;
      const curSlide = draft.slides[idx];
      const maxS = getSlideMaxStep(curSlide);
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
        e.preventDefault();
        if (rehearsalStep < maxS) setRehearsalStep((v) => v + 1);
        else if (idx + 1 < draft.slides.length) {
          setSelectedSlideId(draft.slides[idx + 1].id);
          setRehearsalStep(0);
        }
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        if (rehearsalStep > 0) setRehearsalStep((v) => v - 1);
        else if (idx > 0) {
          const prevSlide = draft.slides[idx - 1];
          setSelectedSlideId(prevSlide.id);
          setRehearsalStep(getSlideMaxStep(prevSlide));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rehearsing, draft, selectedSlideId, rehearsalStep]);

  const selectedSlideIdx = useMemo(() => {
    if (!draft || draft.slides.length === 0) return 0;
    const idx = selectedSlideId ? draft.slides.findIndex((s) => s.id === selectedSlideId) : 0;
    return idx >= 0 ? idx : 0;
  }, [draft, selectedSlideId]);

  const selectedSlide = draft?.slides[selectedSlideIdx];

  useEffect(() => {
    setPreviewStep(0);
    setSelectedCanvasElementId(null);
    setFocusedProductId(selectedSlide?.productId ?? null);
  }, [selectedSlide?.id, selectedSlide?.productId]);

  const thumbnailSnapshot: PresentationSnapshot | null = useMemo(() => {
    if (!draft) return null;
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
      interactive: previewActivities(draft, "idle")
    };
  }, [draft, selectedSlideIdx, previewStep]);

  const previewSnapshot = useMemo(() => {
    if (!draft || !thumbnailSnapshot || selectedSlide?.layout !== "interactive") return thumbnailSnapshot;
    const phase = selectedSlide.data.interactiveType === "quiz-results" ? "revealed" : previewPhase;
    return phase === "idle" ? thumbnailSnapshot : { ...thumbnailSnapshot, interactive: previewActivities(draft, phase) };
  }, [draft, thumbnailSnapshot, previewPhase, selectedSlide]);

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
    if(team.teamMode){ void team.logout();return; }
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
    if (op.type === "deleteProduct" && !window.confirm("Удалить раздел? Его слайды останутся среди общих.")) return;
    if (op.type === "deleteSlide" && !window.confirm("Удалить слайд из презентации?")) return;
    pushHistory();
    setStructureDirty(true);

    setDraft((prev) => {
      if (!prev) return prev;
      const slides = [...prev.slides];
      const products = [...prev.products];
      const renumber = (list: Product[]) => list.map((product, i) => {
        if (product.index === i + 1) return product;
        setDirtyProductIds(ids => new Set(ids).add(product.id));
        const autoCode = String(product.index).padStart(2, "0");
        return { ...product, index: i + 1, code: product.code === autoCode ? String(i + 1).padStart(2, "0") : product.code };
      });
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
          const copy = duplicateSlide(prev, slides[idx], op.newSlideId);
          if (copy.polls !== polls || copy.quizzes !== quizzes) setInteractiveDirty(true);
          polls = copy.polls;
          quizzes = copy.quizzes;
          slides.splice(idx + 1, 0, copy.slide);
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
        const idx = slides.findIndex(s => s.id === op.slideId);
        setSelectedSlideId((cur) => cur === op.slideId
          ? nextSlides[Math.min(idx, nextSlides.length - 1)]?.id ?? null : cur);
        return { ...prev, slides: nextSlides };
      } else if (op.type === "moveSlide") {
        const fromIdx = slides.findIndex((s) => s.id === op.slideId);
        const toIdx = slides.findIndex((s) => s.id === op.targetSlideId);
        if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
          // Adjacent slides in one group can be separated by unrelated slides in playback.
          [slides[fromIdx], slides[toIdx]] = [slides[toIdx], slides[fromIdx]];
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
          // Move the two chapters in playback as well, preserving other slides' positions.
          const pair = products.slice(Math.min(idx, nextIdx), Math.max(idx, nextIdx) + 1);
          const sequence = pair.flatMap(p => slides.filter(s => s.productId === p.id));
          let cursor = 0;
          slides.forEach((s, i) => {
            if (pair.some(p => p.id === s.productId)) slides[i] = sequence[cursor++];
          });
          return { ...prev, slides, products: renumber(products) };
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
        return { ...prev, products: renumber(nextProducts), slides: updatedSlides };
      } else if (op.type === "importSlides") {
        let targetProductId = op.productId;
        if (op.newProduct) {
          products.push(op.newProduct);
          setDirtyProductIds((d) => new Set(d).add(op.newProduct!.id));
          targetProductId = op.newProduct.id;
        }
        const pollIdMap = new Map<string, string>();
        for (const [oldId, pollCfg] of Object.entries(op.polls ?? {})) {
          if (!pollCfg || !Array.isArray(pollCfg.options) || pollCfg.options.length < 2) continue;
          const nextId = polls[oldId] ? `poll-${Math.random().toString(36).slice(2, 9)}` : oldId;
          pollIdMap.set(oldId, nextId);
          polls = { ...polls, [nextId]: { ...pollCfg, id: nextId, productId: targetProductId } };
          setInteractiveDirty(true);
        }
        const quizIdMap = new Map<string, string>();
        for (const [oldId, quizCfg] of Object.entries(op.quizzes ?? {})) {
          if (!quizCfg || !Array.isArray(quizCfg.options) || quizCfg.options.length < 2) continue;
          const nextId = quizzes[oldId] ? `quiz-${Math.random().toString(36).slice(2, 9)}` : oldId;
          quizIdMap.set(oldId, nextId);
          quizzes = { ...quizzes, [nextId]: { ...quizCfg, id: nextId, productId: targetProductId } };
          setInteractiveDirty(true);
        }
        const existingIds = new Set(slides.map((s) => s.id));
        const stamped = op.slides.map((raw) => {
          const cloned = JSON.parse(JSON.stringify(raw)) as Slide;
          const slideId = existingIds.has(cloned.id) ? `slide-imp-${Math.random().toString(36).slice(2, 9)}` : cloned.id;
          existingIds.add(slideId);
          cloned.id = slideId;
          cloned.productId = targetProductId;
          if (cloned.layout === "interactive") {
            if (cloned.data.interactiveType === "poll") {
              cloned.data.interactiveId = pollIdMap.get(cloned.data.interactiveId) ?? cloned.data.interactiveId;
            } else if (cloned.data.interactiveType === "quiz") {
              cloned.data.interactiveId = quizIdMap.get(cloned.data.interactiveId) ?? cloned.data.interactiveId;
            }
          }
          return cloned;
        });

        if (targetProductId) {
          let lastProdIdx = -1;
          slides.forEach((s, i) => {
            if (s.productId === targetProductId) lastProdIdx = i;
          });
          if (lastProdIdx >= 0) {
            slides.splice(lastProdIdx + 1, 0, ...stamped);
          } else {
            slides.push(...stamped);
          }
        } else {
          slides.push(...stamped);
        }
        setDirtySlideIds((d) => {
          const n = new Set(d);
          stamped.forEach((s) => n.add(s.id));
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
    return (
      <div>
        <StudioDashboard login={userLogin} logout={logout} headers={authHeaders}
          decks={decksList} listError={listError} loading={listLoading} filter={listFilter} setFilter={setListFilter}
          query={searchQuery} setQuery={setSearchQuery} title={newDeckTitle} setTitle={setNewDeckTitle}
          isPublic={newDeckPublic} setPublic={setNewDeckPublic} reload={fetchDecksList}
          share={setShareTargetDeck} broadcast={d => setBroadcastModalTarget({id:d.id,title:d.title})}
          fileRef={importJsonRef} openDeck={(id, replace) => {
            navigate("/studio/" + encodeURIComponent(id), { replace });
          }} />

        {shareTargetDeck && (
          <ShareDeckModal
            open={Boolean(shareTargetDeck)}
            meta={shareTargetDeck}
            currentLogin={userLogin}
            authHeaders={authHeaders}
            onClose={() => setShareTargetDeck(null)}
            onUpdated={(updatedMeta) => {
              setShareTargetDeck(updatedMeta);
              setDecksList((prev) => prev.map((x) => (x.id === updatedMeta.id ? {...x,...updatedMeta} : x)));
            }}
          />
        )}

        {broadcastModalTarget && (
          <BroadcastModal
            deckId={broadcastModalTarget.id}
            deckTitle={broadcastModalTarget.title}
            userLogin={userLogin}
            onClose={() => setBroadcastModalTarget(null)}
            onStatusChange={info=>setDecksList(prev=>prev.map(d=>d.id===info.deckId ? {...d,broadcastLive:info.isLive,broadcastAudienceCount:info.audienceCount} : d))}
          />
        )}
      </div>
    );
  }

  // ---------------- COLLABORATIVE EDITOR (/studio/:deckId) ----------------
  if(deckError)return <main className="le-import">
    <section><Link to="/studio"><Logo/></Link>
      <h1>Не удалось открыть презентацию</h1><p role="alert">{deckError}</p>
      <button className="le-button le-play" onClick={()=>void loadStudioDeck()}>Повторить</button>
      <Link to="/studio">К списку презентаций</Link>
      {!team.teamMode && <button className="le-button" onClick={logout}>Сменить логин</button>}
    </section>
  </main>;
  if(deckLoading || !draft || !previewSnapshot || !thumbnailSnapshot || deckMeta?.id!==deckId)
    return <main className="le-loading" role="status">Открываем презентацию…</main>;

  const activeProductId = focusedProductId ?? selectedSlide?.productId;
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
  const clampedPreviewStep = Math.min(previewStep, maxStep);
  const otherCollaborators: { socketId: string; login: string; color: string; activeSlideId: string | null }[] = [];

  const switchPanel = (showOutline: boolean) => {
    setOutline(showOutline);
    if (window.matchMedia("(max-width:1023px)").matches)
      window.scrollTo({ top: 0 });
  };

  const selectFromOutline = (slide: Slide) => {
    setSelectedSlideId(slide.id);
    setFocusedProductId(slide.productId);
    switchPanel(false);
  };

  const openPickerFor = (targetProductId?: string | null) => {
    setPickerTargetProductId(targetProductId);
    setShowPicker(true);
  };

  const handleAddSlide = (layout: SlideLayout, kind?: "poll" | "quiz" | "quiz-results") => {
    const targetProductId =
      pickerTargetProductId !== undefined
        ? pickerTargetProductId
        : selectedSlide ? selectedSlide.productId : draft.products[0]?.id ?? null;
    const { slide, newPoll, newQuiz } = createDefaultSlide(targetProductId, layout, kind);
    const sectionDesign = draft.slides.find(
      (s) => s.productId === targetProductId && s.design && team.catalog.enabledPackIds.includes(s.design)
    )?.design;
    const fallbackDesign =
      selectedSlide?.design && team.catalog.enabledPackIds.includes(selectedSlide.design)
        ? selectedSlide.design
        : undefined;
    if (sectionDesign ?? fallbackDesign) slide.design = sectionDesign ?? fallbackDesign;
    const afterSlideId = pickerTargetProductId === undefined ? selectedSlide?.id ?? null : null;

    if (targetProductId) {
      setCollapsedGroups((prev) => ({ ...prev, [targetProductId]: false }));
      setFocusedProductId(targetProductId);
    } else {
      setCollapsedGroups((prev) => ({ ...prev, __general__: false }));
    }

    setSelectedSlideId(slide.id);
    setShowPicker(false);
    switchPanel(false);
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
    setCollapsedGroups(prev => ({...prev, [prodId]:false}));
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

  const reorderSlide = (fromId: string, toSlideId: string | null, targetProductId: string | null) => {
    if (!draft || fromId === toSlideId) return;
    const fromIdx = draft.slides.findIndex((s) => s.id === fromId);
    if (fromIdx < 0) return;
    pushHistory();
    const nextSlides = [...draft.slides];
    const [rawMoved] = nextSlides.splice(fromIdx, 1);
    const moved: Slide = { ...rawMoved, productId: targetProductId };
    if (toSlideId) {
      const targetIdx = nextSlides.findIndex((s) => s.id === toSlideId);
      if (targetIdx >= 0) {
        nextSlides.splice(targetIdx, 0, moved);
      } else {
        nextSlides.push(moved);
      }
    } else {
      let lastGroupIdx = -1;
      nextSlides.forEach((s, i) => {
        if (s.productId === targetProductId) lastGroupIdx = i;
      });
      if (lastGroupIdx >= 0) {
        nextSlides.splice(lastGroupIdx + 1, 0, moved);
      } else {
        nextSlides.push(moved);
      }
    }
    setDraft({ ...draft, slides: nextSlides });
    setDirtySlideIds((prev) => new Set(prev).add(fromId));
    setStructureDirty(true);
    setFocusedProductId(targetProductId);
    setCollapsedGroups((prev) => ({ ...prev, [targetProductId ?? "__general__"]: false }));
  };

  const updateCanvasElement = (elementId: string, patch: Partial<CanvasElement>) => {
    const base = draftRef.current;
    const cur = base?.slides.find((s) => s.id === selectedSlideId);
    if (!base || !cur || cur.layout !== "canvas") return;
    pushHistory(`canvas:${cur.id}:${elementId}`);
    const updatedSlide: Slide = {
      ...cur,
      data: currentCanvas({
        ...cur.data,
        elements: cur.data.elements.map((el) =>
          el.id === elementId ? { ...el, ...patch } : el
        )
      })
    };
    const next = {
      ...base,
      slides: base.slides.map((s) => (s.id === updatedSlide.id ? updatedSlide : s))
    };
    draftRef.current = next;
    setDraft(next);
    queueSlidePatch(updatedSlide);
  };

  const deleteCanvasElement = (elementId: string) => {
    const base = draftRef.current;
    const cur = base?.slides.find((s) => s.id === selectedSlideId);
    if (!base || !cur || cur.layout !== "canvas") return;
    pushHistory(`canvas-del:${cur.id}:${elementId}`);
    const updatedSlide: Slide = {
      ...cur,
      data: currentCanvas({ ...cur.data, elements: cur.data.elements.filter((el) => el.id !== elementId) })
    };
    const next = {
      ...base,
      slides: base.slides.map((s) => (s.id === updatedSlide.id ? updatedSlide : s))
    };
    draftRef.current = next;
    setDraft(next);
    setSelectedCanvasElementId(null);
    queueSlidePatch(updatedSlide);
  };

  const duplicateCanvasElement = (elementId: string) => {
    const base = draftRef.current;
    const cur = base?.slides.find((s) => s.id === selectedSlideId);
    if (!base || !cur || cur.layout !== "canvas") return;
    const target = cur.data.elements.find((el) => el.id === elementId);
    if (!target) return;
    pushHistory(`canvas-dup:${cur.id}:${elementId}`);
    const maxZ = Math.max(0, ...cur.data.elements.map((e) => e.zIndex ?? 0));
    const copy: CanvasElement = {
      ...structuredClone(target),
      id: `el-${Math.random().toString(36).slice(2, 8)}`,
      x: Math.min(1200, target.x + 24),
      y: Math.min(640, target.y + 24),
      zIndex: maxZ + 1
    };
    const updatedSlide: Slide = {
      ...cur,
      data: currentCanvas({ ...cur.data, elements: [...cur.data.elements, copy] })
    };
    const next = {
      ...base,
      slides: base.slides.map((s) => (s.id === updatedSlide.id ? updatedSlide : s))
    };
    draftRef.current = next;
    setDraft(next);
    setSelectedCanvasElementId(copy.id);
    queueSlidePatch(updatedSlide);
  };

  return (
    <div className="le-studio min-h-screen p-4 space-y-4">
      {/* Studio Top Header */}
      <header className="le-studio-head">
        <div className="le-studio-name">
          <Link to="/studio" title="Все презентации" aria-label="Все презентации" onClick={e=>{
            if(hasUnsavedChanges){e.preventDefault();setLeaveTo("/studio")}
          }}>
            <ArrowLeft size={18}/> Studio
          </Link>
          <input
            type="text" disabled={saving} aria-label="Название презентации"
            value={draft.title}
            onChange={(e) => {
              const title = e.target.value;
              pushHistory("meta:title");
              setDraft({ ...draft, title });
              queueMetaPatch({ title });
            }}
            className="bg-white/5 border border-white/15 rounded-lg px-3 py-1 text-sm font-bold text-white focus:outline-none focus:border-amber-400"
          />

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

          {errorMsg && <span role="alert" className="text-xs text-rose-300">{errorMsg}</span>}
          {saveConflict && hasUnsavedChanges && (
            <button type="button" className="px-2 py-1 rounded-lg text-xs border border-white/20"
              onClick={() => downloadFile(new Blob([JSON.stringify(draft)], { type: "application/json" }),
                (deckId || "deck") + "-draft.json")}>
              Скачать текущие правки
            </button>
          )}
        </div>
        <div className="le-studio-actions" inert={saving} data-history={historyVersion}>
          <div className="le-studio-undo-group inline-flex items-center rounded-lg bg-white/5 border border-white/15 overflow-hidden">
            <button
              type="button"
              disabled={saving || historyRef.current.past.length === 0}
              onClick={() => applyHistory("undo")}
              title="Отменить (Ctrl+Z)"
              aria-label="Отменить (Ctrl+Z)"
              className="p-1.5 text-slate-200 hover:bg-white/10 disabled:opacity-30"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={saving || historyRef.current.future.length === 0}
              onClick={() => applyHistory("redo")}
              title="Повторить (Ctrl+Shift+Z)"
              aria-label="Повторить (Ctrl+Shift+Z)"
              className="p-1.5 text-slate-200 hover:bg-white/10 disabled:opacity-30 border-l border-white/10"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <StudioStyleButton
            slides={draft.slides}
            index={selectedSlideIdx}
            products={draft.products}
            externalOpen={styleOpenReq}
            onConsumeExternalOpen={() => setStyleOpenReq(null)}
            apply={(slides, summary) => {
              pushHistory();
              const changed = slides.filter((s, i) => s !== draft.slides[i]).map((s) => s.id);
              setDraft((prev) => (prev ? { ...prev, slides } : prev));
              setDirtySlideIds((prev) => new Set([...prev, ...changed]));
              if (summary?.scope === "section") {
                flashStatus(`Оформление применено: ${summary.sectionLabel} (${summary.count} сл.)`);
              } else if (summary?.scope === "all") {
                flashStatus(`Оформление применено ко всем слайдам (${summary.count})`);
              }
            }}
            onApplyProductTheme={(productId, themeId) => {
              const target = draft.products.find((p) => p.id === productId);
              if (!target) return;
              const m = MOOD_THEMES[themeId];
              const updated: Product = {
                ...target,
                themeId,
                accentOverride: undefined,
                theme: {
                  accent: m.accent,
                  accentText: m.accentText,
                  accentSoft: m.accentSoft,
                  accentBorder: m.accentBorder,
                  accentGlow: m.accentGlow,
                  accentGlowStrong: m.accentGlowStrong
                }
              };
              setDraft((prev) =>
                prev
                  ? { ...prev, products: prev.products.map((p) => (p.id === updated.id ? updated : p)) }
                  : prev
              );
              queueProductPatch(updated);
            }}
          />

          <button
            type="button"
            disabled={saving || !hasUnsavedChanges}
            onClick={() => void saveStudioChanges()}
            title={autosaveEnabled ? "Сохранить изменения (Ctrl+S) · Автосохранение включено" : "Сохранить изменения (Ctrl+S)"}
            className={`le-save-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              hasUnsavedChanges
                ? "reflect-btn-primary"
                : "bg-white/8 border border-white/15 text-slate-400"
            }`}
          >
            {hasUnsavedChanges ? <Save className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{saving ? "Сохранение…" : hasUnsavedChanges ? "Сохранить" : "Сохранено"}</span>
            {autosaveEnabled && <i className="le-autosave-dot" title="Автосохранение включено" aria-hidden="true" />}
          </button>

          <div className="le-studio-menu-wrap" ref={moreMenuRef}>
            <button
              type="button"
              data-studio-more-trigger
              aria-label="Ещё действия"
              aria-haspopup="menu"
              aria-expanded={showMoreMenu}
              onClick={() => {
                setShowImportMenu(false);
                setShowMoreMenu((v) => !v);
              }}
              className="le-studio-more-btn"
            >
              <MoreHorizontal className="w-4 h-4" />
              <span>Ещё</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            </button>
            {showMoreMenu && (
              <div className="le-studio-menu" role="menu" aria-label="Дополнительные действия">
                <button
                  type="button"
                  role="menuitem"
                  disabled={draft.slides.length === 0}
                  onClick={() => {
                    setShowMoreMenu(false);
                    setRehearsalStep(0);
                    setRehearsing(true);
                  }}
                >
                  <Play className="w-4 h-4" />
                  <span>
                    <strong>Репетиция</strong>
                    <small>Полноэкранный прогон слайдов без эфира</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowExportModal(true);
                  }}
                >
                  <Download className="w-4 h-4" />
                  <span>
                    <strong>Экспорт</strong>
                    <small>HTML, PDF, PowerPoint или .cuestage.zip</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMoreMenu(false);
                    packageInputRef.current?.click();
                  }}
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    <strong>Обновить из .cuestage.zip</strong>
                    <small>Загрузить правки от локального агента</small>
                  </span>
                </button>
                {(deckMeta?.role === "owner" || !deckMeta?.ownerLogin) && (
                  <button type="button" role="menuitem" onClick={() => {
                    setShowMoreMenu(false);
                    setShowHistory(true);
                  }}>
                    <History />
                    <span><strong>История версий</strong><small>Сейчас версия {loadedVersion} · Вернуться к предыдущей</small></span>
                  </button>
                )}
                {deckMeta && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShareTargetDeck(deckMeta);
                    }}
                  >
                    <Share2 className="w-4 h-4" />
                    <span>
                      <strong>Доступ и соавторы</strong>
                      <small>Пригласить коллег по логину или открыть ссылку</small>
                    </span>
                  </button>
                )}
                <hr />
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={autosaveEnabled}
                  onClick={() => {
                    const next = !autosaveEnabled;
                    setAutosaveEnabled(next);
                    try { localStorage.setItem("cuestage_autosave", next ? "1" : "0"); } catch {}
                  }}
                >
                  <Save className="w-4 h-4" />
                  <span>
                    <strong>Автосохранение</strong>
                    <small>Сохранять правки через 4 секунды</small>
                  </span>
                  <b className="le-menu-pill" data-on={autosaveEnabled}>{autosaveEnabled ? "Вкл" : "Выкл"}</b>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowShortcutsModal(true);
                  }}
                >
                  <Keyboard className="w-4 h-4" />
                  <span>
                    <strong>Горячие клавиши</strong>
                    <small>Быстрые команды клавиатуры (?)</small>
                  </span>
                </button>
                {team.teamMode && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false);
                      if (hasUnsavedChanges) window.open("/demo", "_blank", "noopener,noreferrer");
                      else navigate("/demo");
                    }}
                  >
                    <HelpCircle className="w-4 h-4" />
                    <span>
                      <strong>Гид по возможностям</strong>
                      <small>Интерактивный обзор с живыми примерами</small>
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          <ExportButton
            hideTrigger
            externalOpen={showExportModal}
            ensureSaved={saveStudioChanges}
            onExternalClose={() => setShowExportModal(false)}
            studio
            deckId={deckId}
            authHeaders={authHeaders}
            getDeck={() => draft}
          />
          <input
            ref={packageInputRef}
            type="file"
            accept=".zip,.cuestage.zip,application/zip"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) setPackageFile(file);
            }}
          />

          <button
            type="button"
            disabled={saving} onClick={() => setBroadcastModalTarget({ id: deckId, title: draft.title })}
            className={`le-broadcast px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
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
            {editorBroadcastInfo?.isLive?"В эфире":"Вещание"}
          </button>
        </div>
      </header>

      {editorBroadcastInfo?.isLive && (
        <div className="px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-100 font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Эфир активен · зрителей: {editorBroadcastInfo.audienceCount}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/director/${encodeURIComponent(deckId)}`}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-lg bg-emerald-500/25 border border-emerald-300/40 text-emerald-50 hover:bg-emerald-500/35 inline-flex items-center gap-1 font-semibold"
            >
              <ExternalLink className="w-3 h-3" /> Пульт ведущего
            </Link>
            <Link
              to={`/stage/${encodeURIComponent(deckId)}`}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white hover:bg-white/15 inline-flex items-center gap-1 font-semibold"
            >
              <Monitor className="w-3 h-3" /> Экран
            </Link>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(editorBroadcastInfo.joinUrl);
                  flashStatus("Ссылка для зрителей скопирована");
                } catch {
                  flashStatus("Откройте «Вещание», чтобы скопировать ссылку");
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white hover:bg-white/15 inline-flex items-center gap-1 font-semibold"
            >
              <Copy className="w-3 h-3" /> Ссылка зрителям
            </button>
          </div>
        </div>
      )}

      {showHistory && <VersionHistory deckId={deckId} version={loadedVersion} headers={authHeaders}
        dirty={hasUnsavedChanges || saving} close={() => setShowHistory(false)}
        restored={version => {
          setShowHistory(false);
          void loadStudioDeck(true);
          flashStatus("Восстановлено как версия " + version);
        }} />}
      {packageFile && <PackageReview file={packageFile} deckId={deckId} deck={draft} version={loadedVersion}
        headers={authHeaders} dirty={hasUnsavedChanges || saving} close={() => setPackageFile(undefined)}
        updated={() => {
          setPackageFile(undefined);
          void loadStudioDeck(true);
          flashStatus("Изменения из пакета применены");
        }} />}
      {leaveTo && <EditorDialog title="Сохранить изменения?" busy={saving} close={()=>setLeaveTo("")}
        footer={<>
          <button className="le-button" disabled={saving} onClick={()=>{setLeaveTo("");navigate(leaveTo)}}>Выйти без сохранения</button>
          <button className="le-button le-play" disabled={saving} onClick={async()=>{
            if(await saveStudioChanges()){setLeaveTo("");navigate(leaveTo)}
          }}>Сохранить и выйти</button>
        </>}>
        <p>В презентации «{draft.title}» есть несохранённые изменения.</p>
        {errorMsg && <p role="alert">{errorMsg}</p>}
      </EditorDialog>}
      <div inert={saving} data-outline={outline} className="le-studio-grid grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT SIDEBAR: Section Settings + Nested Product -> Slides Tree */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="le-studio-nav">
            <button onClick={() => switchPanel(false)}><ArrowLeft size={16}/>К слайду {selectedSlideIdx+1}</button>
            <button onClick={handleAddChapter}><FolderPlus size={16}/>Новый раздел</button>
          </div>
          <div className="le-studio-extra aurora-card">
            <button
              type="button"
              onClick={() => setShowAiModal(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-500/20 border border-violet-400/45 text-violet-200 hover:bg-violet-500/30 inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" /> ИИ-помощник
            </button>

            <div className="le-studio-menu-wrap" ref={importMenuRef} style={{ flex: "1 0 94px" }}>
              <button
                type="button"
                data-studio-import-trigger
                aria-haspopup="menu"
                aria-expanded={showImportMenu}
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowImportMenu((v) => !v);
                }}
                className="w-full px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <FileUp className="w-3.5 h-3.5" /> Импорт
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
              {showImportMenu && (
                <div className="le-studio-menu le-studio-menu-left" role="menu" aria-label="Варианты импорта">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowImportMenu(false);
                      setPptxTargetSection("__new__");
                      setShowPptxModal(true);
                    }}
                  >
                    <FileUp className="w-4 h-4" />
                    <span>
                      <strong>PowerPoint / PDF</strong>
                      <small>Слайды картинками или через ИИ с проверкой шрифтов</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowImportMenu(false);
                      setSectionImportTarget("__new__");
                      setShowSectionImportModal(true);
                    }}
                  >
                    <FolderInput className="w-4 h-4" />
                    <span>
                      <strong>Раздел из Studio / JSON</strong>
                      <small>Добавить слайды коллеги в раздел</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowImportMenu(false);
                      packageInputRef.current?.click();
                    }}
                  >
                    <Upload className="w-4 h-4" />
                    <span>
                      <strong>Обновить из .cuestage.zip</strong>
                      <small>Подтянуть архив локального агента</small>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
          <details className="le-studio-opts aurora-card">
            <summary>Настройки презентации</summary>
            <select
              title="Фон презентации по умолчанию"
              value={draft.bgStyle || "glow"}
              onChange={(e) => {
                const bgStyle = e.target.value as BgStyle;
                pushHistory("meta:bg");
                setDraft({ ...draft, bgStyle });
                queueMetaPatch({ bgStyle });
              }}
              className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-xs text-white"
            >
              {BG_STYLE_OPTIONS.map((b) => (
                <option key={b.id} value={b.id} className="bg-[#0B1121]">
                  Фон: {b.label}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
              <input
                type="checkbox"
                checked={Boolean(draft.zoomCleanMode)}
                onChange={(e) => {
                  const zoomCleanMode = e.target.checked;
                  pushHistory("meta:zoom");
                  setDraft({ ...draft, zoomCleanMode });
                  queueMetaPatch({ zoomCleanMode });
                }}
              />
              <span>Упростить фон для Zoom</span>
            </label>
            <details className="cs-fields">
              <summary>Оформление на телефоне</summary>
              <label>Цвет мероприятия
                <input type="color" value={draft.curtain.audienceColor || "#583bd2"} onChange={e => {
                  pushHistory("audience-color");
                  const curtain = { ...draft.curtain, audienceColor: e.currentTarget.value };
                  setDraft({ ...draft, curtain }); queueMetaPatch({ curtain });
                }}/>
              </label>
              <ImageUploader authHeaders={authHeaders} label="Логотип мероприятия" uploadOnly
                imageUrl={draft.curtain.audienceLogoUrl}
                onChangeUrl={audienceLogoUrl => {
                  pushHistory("audience-logo");
                  setDraft(prev => prev && ({ ...prev, curtain: { ...prev.curtain, audienceLogoUrl: audienceLogoUrl || "" } }));
                  setMetaDirty(true);
                }} />
            </details>
          </details>
          <details
            ref={sectionSettingsRef}
            open={sectionSettingsOpen}
            onToggle={(e) => setSectionSettingsOpen((e.currentTarget as HTMLDetailsElement).open)}
            className="le-section-details aurora-card"
          >
            <summary className="le-section-summary">
              <span className="le-section-summary-title">
                <Settings2 size={14} />
                {selectedProduct
                  ? `Раздел ${selectedProduct.code} · ${selectedProduct.name}`
                  : "Настройки раздела"}
              </span>
              {selectedProduct && (
                <small>{Math.round((selectedProduct.slotDurationSec ?? 480) / 60)} мин</small>
              )}
              <button
                type="button"
                data-desktop-chapter
                title="Новый раздел"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleAddChapter();
                  setSectionSettingsOpen(true);
                }}
                className="le-section-add-btn"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Раздел</span>
              </button>
            </summary>
            <div className="p-3.5 pt-2.5 space-y-2.5 border-t border-white/10">

            {selectedSlide && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-400 shrink-0">Раздел слайда</span>
                <select
                  aria-label="Раздел слайда"
                  value={selectedSlide.productId || ""}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    setFocusedProductId(val);
                    setCollapsedGroups(prev => ({...prev, [val ?? "__general__"]:false}));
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
                <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                  <input
                    type="text"
                    aria-label="Название раздела"
                    value={selectedProduct.name}
                    onChange={(e) => {
                      const updated: Product = { ...selectedProduct, name: e.target.value };
                      pushHistory(`prod:${selectedProduct.id}:name`);
                      setDraft({
                        ...draft,
                        products: draft.products.map((p) => (p.id === updated.id ? updated : p))
                      });
                      queueProductPatch(updated);
                    }}
                    placeholder="Название продукта"
                    className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-xs font-semibold text-white"
                  />
                  <div className="flex items-center gap-1">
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
                      className="flex-1 rounded-lg bg-white/5 border border-white/15 px-1 py-1 text-[11px] text-amber-300 text-center"
                    />
                    <span className="text-[10px] text-slate-400">мин</span>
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

                <button
                  type="button"
                  onClick={() =>
                    setStyleOpenReq({ scope: "section", productId: selectedProduct.id, nonce: Date.now() })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-violet-500/15 border border-violet-400/35 text-violet-200 hover:bg-violet-500/25 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Palette className="w-3.5 h-3.5" /> Оформление всего раздела
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSectionImportTarget(selectedProduct.id);
                    setShowSectionImportModal(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <FolderInput className="w-3.5 h-3.5" /> Импорт презентации в раздел
                </button>
              </div>
            )}
            </div>
          </details>

          {/* Nested Product -> Slides Tree */}
          <div className="aurora-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Слайды · {draft.slides.length}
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
                <div
                  className={`px-2.5 py-2 flex items-center justify-between gap-2 bg-white/[0.03] ${
                    dropTargetKey === "folder:__general__" ? "ring-1 ring-amber-400 bg-amber-500/15" : ""
                  }`}
                  onDragOver={(e) => {
                    if (!dragSlideId) return;
                    e.preventDefault();
                    setDropTargetKey("folder:__general__");
                  }}
                  onDragLeave={() => {
                    if (dropTargetKey === "folder:__general__") setDropTargetKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromId = dragSlideId || e.dataTransfer.getData("text/plain");
                    setDragSlideId(null);
                    setDropTargetKey(null);
                    if (fromId) reorderSlide(fromId, null, null);
                  }}
                >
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
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="Импортировать презентацию в общие слайды"
                      aria-label="Импортировать презентацию в общие слайды"
                      onClick={() => {
                        setSectionImportTarget("__general__");
                        setShowSectionImportModal(true);
                      }}
                      className="p-1 rounded-md text-emerald-300 hover:bg-white/10"
                    >
                      <FolderInput className="w-3 h-3" />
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
                </div>

                {!collapsedGroups.__general__ && (
                  <div className="p-1.5 pl-3 ml-2.5 border-l border-white/15 space-y-1">
                    {generalItems.length === 0 ? (
                      <div className="text-[11px] text-slate-500 px-2 py-1">Нет общих слайдов</div>
                    ) : (
                      generalItems.map(({ slide: s, globalIdx }, localIdx) => {
                        const active = s.id === selectedSlide?.id;
                        const viewers = otherCollaborators.filter((c) => c.activeSlideId === s.id);
                        return (
                          <div
                            key={s.id}
                            draggable
                            onDragStart={(e) => {
                              setDragSlideId(s.id);
                              e.dataTransfer.effectAllowed = "move";
                              e.dataTransfer.setData("text/plain", s.id);
                            }}
                            onDragOver={(e) => {
                              if (!dragSlideId || dragSlideId === s.id) return;
                              e.preventDefault();
                              setDropTargetKey(s.id);
                            }}
                            onDragLeave={() => {
                              if (dropTargetKey === s.id) setDropTargetKey(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const fromId = dragSlideId || e.dataTransfer.getData("text/plain");
                              setDragSlideId(null);
                              setDropTargetKey(null);
                              if (fromId && fromId !== s.id) reorderSlide(fromId, s.id, null);
                            }}
                            onDragEnd={() => {
                              setDragSlideId(null);
                              setDropTargetKey(null);
                            }}
                            className={`px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-1 ${
                              dropTargetKey === s.id
                                ? "border-amber-400 bg-amber-500/20"
                                : active
                                  ? "bg-amber-500/18 border-amber-400"
                                  : "border-transparent bg-white/[0.02] hover:bg-white/[0.06]"
                            }`}
                          >
                            <GripVertical className="w-3 h-3 text-slate-500 shrink-0 cursor-grab" aria-hidden="true" />
                            <button
                              type="button"
                              aria-current={active}
                              onClick={() => selectFromOutline(s)}
                              className="le-slide-jump flex-1 text-left min-w-0"
                            >
                              <StudioMini deck={draft} index={globalIdx} snapshot={thumbnailSnapshot}/>
                              <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                <span className="truncate">
                                  {globalIdx + 1}. {slideTitle(s, draft)}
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
                              <div className="text-[10px] text-slate-400 uppercase">{slideLabel(s)}</div>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button title="Переместить вверх" aria-label="Переместить вверх"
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
                              <button title="Переместить вниз" aria-label="Переместить вниз"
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
                              <button title="Дублировать слайд" aria-label="Дублировать слайд"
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
                              <button title="Удалить слайд" aria-label="Удалить слайд"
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
                      className={`px-2.5 py-2 flex items-center justify-between gap-1.5 bg-white/[0.03] ${
                        dropTargetKey === `folder:${product.id}` ? "ring-1 ring-amber-400 bg-amber-500/15" : ""
                      }`}
                      style={{ borderLeft: `4px solid ${resolvedAccent}` }}
                      onDragOver={(e) => {
                        if (!dragSlideId) return;
                        e.preventDefault();
                        setDropTargetKey(`folder:${product.id}`);
                      }}
                      onDragLeave={() => {
                        if (dropTargetKey === `folder:${product.id}`) setDropTargetKey(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromId = dragSlideId || e.dataTransfer.getData("text/plain");
                        setDragSlideId(null);
                        setDropTargetKey(null);
                        if (fromId) reorderSlide(fromId, null, product.id);
                      }}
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
                          title={`Настройки раздела ${product.name}`}
                          aria-label={`Настройки раздела ${product.name}`}
                          onClick={() => {
                            setFocusedProductId(product.id);
                            setSectionSettingsOpen(true);
                            sectionSettingsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                          }}
                          className="p-1 rounded text-slate-400 hover:bg-white/10"
                        >
                          <Settings2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title={`Импортировать презентацию в раздел ${product.name}`}
                          aria-label={`Импортировать презентацию в раздел ${product.name}`}
                          onClick={() => {
                            setSectionImportTarget(product.id);
                            setShowSectionImportModal(true);
                          }}
                          className="p-1 rounded text-emerald-300 hover:bg-white/10"
                        >
                          <FolderInput className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title={`Оформление раздела ${product.name}`}
                          aria-label={`Оформление раздела ${product.name}`}
                          onClick={() =>
                            setStyleOpenReq({ scope: "section", productId: product.id, nonce: Date.now() })
                          }
                          className="p-1 rounded text-violet-300 hover:bg-white/10"
                        >
                          <Palette className="w-3 h-3" />
                        </button>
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
                          entries.map(({ slide: s, globalIdx }, localIdx) => {
                            const active = s.id === selectedSlide?.id;
                            const viewers = otherCollaborators.filter(
                              (c) => c.activeSlideId === s.id
                            );
                            return (
                              <div
                                key={s.id}
                                draggable
                                onDragStart={(e) => {
                                  setDragSlideId(s.id);
                                  e.dataTransfer.effectAllowed = "move";
                                  e.dataTransfer.setData("text/plain", s.id);
                                }}
                                onDragOver={(e) => {
                                  if (!dragSlideId || dragSlideId === s.id) return;
                                  e.preventDefault();
                                  setDropTargetKey(s.id);
                                }}
                                onDragLeave={() => {
                                  if (dropTargetKey === s.id) setDropTargetKey(null);
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  const fromId = dragSlideId || e.dataTransfer.getData("text/plain");
                                  setDragSlideId(null);
                                  setDropTargetKey(null);
                                  if (fromId && fromId !== s.id) reorderSlide(fromId, s.id, product.id);
                                }}
                                onDragEnd={() => {
                                  setDragSlideId(null);
                                  setDropTargetKey(null);
                                }}
                                className={`px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-1 ${
                                  dropTargetKey === s.id
                                    ? "border-amber-400 bg-amber-500/20"
                                    : active
                                      ? "bg-amber-500/18 border-amber-400"
                                      : "border-transparent bg-white/[0.02] hover:bg-white/[0.06]"
                                }`}
                              >
                                <GripVertical className="w-3 h-3 text-slate-500 shrink-0 cursor-grab" aria-hidden="true" />
                                <button
                                  type="button"
                                  onClick={() => selectFromOutline(s)}
                                  aria-current={active}
                                  className="le-slide-jump flex-1 text-left min-w-0"
                                >
                                  <StudioMini deck={draft} index={globalIdx} snapshot={thumbnailSnapshot}/>
                                  <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                                    <span className="truncate">
                                      {globalIdx + 1}. {slideTitle(s, draft)}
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
                                    <span>{slideLabel(s)}</span>
                                    {hasAppearanceOverride(s) && (
                                      <span className="text-amber-300">• стиль</span>
                                    )}
                                  </div>
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button title="Переместить вверх" aria-label="Переместить вверх"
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
                                  <button title="Переместить вниз" aria-label="Переместить вниз"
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
                                  <button title="Дублировать слайд" aria-label="Дублировать слайд"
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
                                  <button title="Удалить слайд" aria-label="Удалить слайд"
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
        <section className="lg:col-span-8 space-y-4 cs-workspace">
          <div className="le-studio-nav">
            <button onClick={() => switchPanel(true)} aria-label="Структура презентации" title="Слайды и разделы"><Folder size={17}/></button>
            <select aria-label="Выбрать слайд" value={selectedSlide?.id??""} onChange={e=>selectFromOutline(draft.slides[e.target.selectedIndex])}>
              {draft.slides.map((slide,i)=><option key={slide.id} value={slide.id}>{i+1}. {slideTitle(slide, draft)}</option>)}
            </select>
            <button type="button" onClick={()=>openPickerFor(undefined)}><Plus size={16}/>Слайд</button>
          </div>
          {draft.slides.length <= 2 && !quickStartDismissed && draft.title === "Новая презентация" && (
            <div className="le-quickstart-strip">
              <div className="le-quickstart-text">
                <strong>Быстрый старт</strong>
                <span>Начните с готового макета, импортируйте файл или попросите ИИ собрать слайды.</span>
              </div>
              <div className="le-quickstart-actions">
                <button type="button" onClick={() => { setPickerMode("add"); setPickerInitialCategory(undefined); openPickerFor(undefined); }}>
                  <LayoutTemplate size={14} /> Из шаблона
                </button>
                {serverTemplates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerMode("add");
                      setPickerInitialCategory("Коллекция сервера");
                      openPickerFor(undefined);
                    }}
                  >
                    <Palette size={14} /> Шаблоны сервера ({serverTemplates.length})
                  </button>
                )}
                <button type="button" onClick={() => { setPptxTargetSection("__new__"); setShowPptxModal(true); }}>
                  <FileUp size={14} /> PPTX / PDF
                </button>
                <button type="button" onClick={() => setShowAiModal(true)}>
                  <Sparkles size={14} /> Собрать с ИИ
                </button>
                <button type="button" aria-label="Скрыть подсказку" className="le-qs-close" onClick={() => setQuickStartDismissed(true)}>
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="le-preview-stage" data-pinned={pinnedPreview}>
            {selectedSlide?.layout === "interactive" && (
              <div className="cs-preview-head">
                <span>Предпросмотр{previewPhase !== "idle" || selectedSlide.data.interactiveType === "quiz-results" ? " · Пример ответов" : ""}</span>
                {selectedSlide.data.interactiveType !== "quiz-results" && <div className="cs-segments" role="group" aria-label="Состояние интерактива">
                  {(Object.keys(previewPhases) as PreviewPhase[]).map(phase => (
                    <button key={phase} aria-pressed={phase === previewPhase} onClick={() => setPreviewPhase(phase)}>{previewPhases[phase]}</button>
                  ))}
                </div>}
              </div>
            )}
            <div className="le-studio-preview aurora-card overflow-hidden">
              <StageCanvas
                deck={draft}
                snapshot={previewSnapshot}
                overrideSlide={selectedSlide}
                overrideStepIndex={clampedPreviewStep}
                enableCurtain={false}
              >
                <SlideRenderer
                  deck={draft}
                  snapshot={previewSnapshot}
                  overrideSlide={selectedSlide}
                  overrideStepIndex={clampedPreviewStep}
                  animate={false}
                  canvasInteractive={selectedSlide?.layout === "canvas"}
                  selectedCanvasElementId={selectedCanvasElementId}
                  onSelectCanvasElement={setSelectedCanvasElementId}
                  onUpdateCanvasElement={updateCanvasElement}
                  onDeleteCanvasElement={deleteCanvasElement}
                  onDuplicateCanvasElement={duplicateCanvasElement}
                />
              </StageCanvas>
            </div>

            <div className="le-preview-bar" role="toolbar" aria-label="Управление предпросмотром">
              <div className="le-preview-nav">
                <button
                  type="button"
                  aria-label="Предыдущий слайд (Alt+←)"
                  title="Предыдущий слайд (Alt+←)"
                  disabled={selectedSlideIdx <= 0}
                  onClick={() => setSelectedSlideId(draft.slides[selectedSlideIdx - 1].id)}
                >
                  <ArrowLeft size={14} />
                </button>
                <span>{selectedSlideIdx + 1} / {draft.slides.length}</span>
                <button
                  type="button"
                  aria-label="Следующий слайд (Alt+→)"
                  title="Следующий слайд (Alt+→)"
                  disabled={selectedSlideIdx >= draft.slides.length - 1}
                  onClick={() => setSelectedSlideId(draft.slides[selectedSlideIdx + 1].id)}
                >
                  <ArrowLeft size={14} style={{ transform: "rotate(180deg)" }} />
                </button>
              </div>

              {maxStep > 0 && (
                <div className="le-preview-steps" role="group" aria-label="Шаги показа">
                  {Array.from({ length: maxStep + 1 }, (_, i) => {
                    const isFinalBentoReveal =
                      selectedSlide?.layout === "bento" &&
                      Boolean(selectedSlide.data.revealImagesOnFocus) &&
                      selectedSlide.data.revealAllAtEnd !== false &&
                      i === selectedSlide.data.items.length + 1;
                    return (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={clampedPreviewStep === i}
                        onClick={() => setPreviewStep(i)}
                      >
                        {i === 0 ? "Обзор" : isFinalBentoReveal ? "Вся" : `Шаг ${i}`}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="le-preview-tools">
                {selectedSlide && (
                  <>
                    <button
                      type="button"
                      title="Сменить макет с сохранением текста"
                      onClick={() => {
                        setPickerMode("replace");
                        setShowPicker(true);
                      }}
                    >
                      <LayoutTemplate size={14} />
                      <span>Макет</span>
                    </button>
                    <button
                      type="button"
                      title="Дублировать слайд (Ctrl+D)"
                      aria-label="Дублировать слайд"
                      onClick={() => {
                        const newId = `${selectedSlide.id}-c-${Math.random().toString(36).slice(2, 5)}`;
                        setSelectedSlideId(newId);
                        emitStructureOp({ type: "duplicateSlide", slideId: selectedSlide.id, newSlideId: newId });
                        flashStatus("Слайд продублирован");
                      }}
                    >
                      <Copy size={14} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-pressed={pinnedPreview}
                  title={pinnedPreview ? "Открепить превью" : "Закрепить превью при прокрутке"}
                  aria-label="Закрепить превью"
                  onClick={() => {
                    setPinnedPreview((v) => {
                      const next = !v;
                      try { localStorage.setItem("cuestage_pin_preview", next ? "1" : "0"); } catch {}
                      return next;
                    });
                  }}
                >
                  {pinnedPreview ? <Pin size={14} /> : <PinOff size={14} />}
                </button>
                <button
                  type="button"
                  title="Горячие клавиши (?)"
                  aria-label="Горячие клавиши"
                  onClick={() => setShowShortcutsModal(true)}
                >
                  <Keyboard size={14} />
                </button>
              </div>
            </div>
          </div>

          {selectedSlide && (
            <SlideEditorPanel
              slide={selectedSlide}
              product={draft.products.find(p => p.id === selectedSlide.productId)}
              allSlides={draft.slides}
              onSeparate={() => {
                const copy = duplicateSlide(draft, selectedSlide, selectedSlide.id);
                pushHistory();
                setDraft({ ...draft, polls: copy.polls, quizzes: copy.quizzes,
                  slides: draft.slides.map(s => s.id === selectedSlide.id ? copy.slide : s) });
                queueSlidePatch(copy.slide);
                setInteractiveDirty(true);
              }}
              onCopyStyle={(ids) => {
                if (selectedSlide.layout !== "interactive") return;
                pushHistory();
                const slides = draft.slides.map(s => {
                  if (!ids.has(s.id) || s.layout !== "interactive") return s;
                  return { ...s, design: selectedSlide.design, themeOverride: selectedSlide.themeOverride,
                    bgStyle: selectedSlide.bgStyle, accentOverride: selectedSlide.accentOverride,
                    data: { ...s.data, backgroundColor: selectedSlide.data.backgroundColor,
                      style: structuredClone(selectedSlide.data.style) } };
                });
                setDraft({ ...draft, slides });
                setDirtySlideIds(prev => new Set([...prev, ...ids]));
                flashStatus("Оформление скопировано на слайды · " + ids.size);
              }}
              authHeaders={authHeaders}
              polls={draft.polls}
              quizzes={draft.quizzes}
              selectedCanvasElementId={selectedCanvasElementId}
              onSelectCanvasElement={setSelectedCanvasElementId}
              onChangeSlide={(updater) => {
                const base = draftRef.current;
                const cur = base?.slides.find((s) => s.id === selectedSlide.id);
                if (!base || !cur) return;
                pushHistory(`slide:${cur.id}`);
                const updated = currentSlide(updater(cur));
                const next = {
                  ...base,
                  slides: base.slides.map((s) => (s.id === cur.id ? updated : s))
                };
                draftRef.current = next;
                setDraft(next);
                queueSlidePatch(updated);
              }}
              onChangePoll={(pollId, updater) => {
                const cur = draft.polls[pollId];
                if (!cur) return;
                pushHistory(`poll:${pollId}`);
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
                pushHistory(`quiz:${quizId}`);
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
        mode={pickerMode}
        initialCategory={pickerInitialCategory}
        currentLayout={selectedSlide?.layout}
        serverTemplates={serverTemplates}
        onPickServerTemplate={(tpl) => {
          const cloned = structuredClone(tpl.slide);
          const suffix = Math.random().toString(36).slice(2, 7);
          cloned.data.elements = cloned.data.elements.map((el, i) => ({
            ...el,
            id: `${el.id}-${suffix}-${i}`
          }));

          if (pickerMode === "replace" && selectedSlide) {
            const curData = selectedSlide.data as unknown as Record<string, unknown>;
            const prevHeadline =
              (typeof curData.headline === "string" && curData.headline.trim()) ||
              (typeof curData.milestone === "string" && curData.milestone.trim()) ||
              (typeof curData.quote === "string" && curData.quote.trim()) ||
              "";
            if (prevHeadline) {
              const titleEl = [...cloned.data.elements]
                .filter((el) => el.type === "text" && (el.style?.fontSize ?? 0) >= 34)
                .sort((a, b) => (b.style?.fontSize ?? 0) - (a.style?.fontSize ?? 0))[0];
              if (titleEl) {
                titleEl.content = prevHeadline;
                cloned.data.headline = prevHeadline;
              }
            }
            const nextSlide: Slide = {
              ...cloned,
              id: selectedSlide.id,
              productId: selectedSlide.productId,
              speakerNotes: selectedSlide.speakerNotes
            };
            pushHistory(`slide:${selectedSlide.id}:tpl`);
            setDraft((prev) => {
              if (!prev) return prev;
              const next: PublicPresentationConfig = {
                ...prev,
                slides: prev.slides.map((s) => (s.id === selectedSlide.id ? nextSlide : s))
              };
              draftRef.current = next;
              return next;
            });
            queueSlidePatch(nextSlide);
            setShowPicker(false);
            setPickerMode("add");
            setPickerInitialCategory(undefined);
            flashStatus(`Применён шаблон «${tpl.name}»`);
            return;
          }

          const targetProductId =
            pickerTargetProductId !== undefined ? pickerTargetProductId : (selectedSlide?.productId ?? null);
          const newSlide: Slide = {
            ...cloned,
            id: `slide-tpl-${suffix}`,
            productId: targetProductId
          };
          pushHistory("slide:add-tpl");
          setDraft((prev) => {
            if (!prev) return prev;
            const insertAt = selectedSlide ? prev.slides.findIndex((s) => s.id === selectedSlide.id) + 1 : prev.slides.length;
            const slides = [...prev.slides];
            slides.splice(Math.max(0, insertAt), 0, newSlide);
            const next = { ...prev, slides };
            draftRef.current = next;
            return next;
          });
          setDirtySlideIds((prev) => new Set([...prev, newSlide.id]));
          setStructureDirty(true);
          setSelectedSlideId(newSlide.id);
          setShowPicker(false);
          setPickerMode("add");
          setPickerInitialCategory(undefined);
          flashStatus(`Добавлен шаблон «${tpl.name}»`);
        }}
        onClose={() => {
          setShowPicker(false);
          setPickerMode("add");
          setPickerInitialCategory(undefined);
        }}
        onPick={(layout, kind) => {
          if (pickerMode === "replace" && selectedSlide) {
            const converted = convertSlideLayout(selectedSlide, layout, kind);
            pushHistory(`slide:${selectedSlide.id}:layout`);
            setDraft((prev) => {
              if (!prev) return prev;
              const next: PublicPresentationConfig = {
                ...prev,
                slides: prev.slides.map((s) => (s.id === selectedSlide.id ? converted.slide : s)),
                polls: converted.poll ? { ...prev.polls, [converted.poll.id]: converted.poll } : prev.polls,
                quizzes: converted.quiz ? { ...prev.quizzes, [converted.quiz.id]: converted.quiz } : prev.quizzes
              };
              draftRef.current = next;
              return next;
            });
            queueSlidePatch(converted.slide);
            if (converted.poll) queueInteractivePatch("poll", converted.poll.id, converted.poll);
            if (converted.quiz) queueInteractivePatch("quiz", converted.quiz.id, converted.quiz);
            setShowPicker(false);
            setPickerMode("add");
            flashStatus("Макет изменён");
            return;
          }
          setPickerMode("add");
          handleAddSlide(layout, kind);
        }}
        design={selectedSlide?.design && team.catalog.enabledPackIds.includes(selectedSlide.design) ? selectedSlide.design:undefined}
      />

      {showShortcutsModal && (
        <EditorDialog
          title="Горячие клавиши Studio"
          close={() => setShowShortcutsModal(false)}
          footer={<button className="le-button le-play" onClick={() => setShowShortcutsModal(false)}>Понятно</button>}
        >
          <div className="le-shortcuts-grid">
            <div><kbd>Ctrl + S</kbd><span>Сохранить презентацию</span></div>
            <div><kbd>Ctrl + Z</kbd><span>Отменить действие</span></div>
            <div><kbd>Ctrl + Shift + Z</kbd><span>Повторить действие</span></div>
            <div><kbd>Ctrl + D</kbd><span>Дублировать текущий слайд</span></div>
            <div><kbd>Alt + ← / →</kbd><span>Предыдущий / следующий слайд</span></div>
            <div><kbd>?</kbd><span>Показать или скрыть эту справку</span></div>
            <div><kbd>Esc</kbd><span>Закрыть открытое окно или меню</span></div>
          </div>
          <p className="le-hint" style={{ marginTop: 12 }}>
            В пульте ведущего работают <kbd>← / →</kbd>, <kbd>L</kbd> (указка), <kbd>Q</kbd> (QR-код) и <kbd>B</kbd> (пауза экрана).
          </p>
        </EditorDialog>
      )}

      {statusMsg && (
        <div className="le-toast" role="status" aria-live="polite">
          <Check size={16} />
          <span>{statusMsg}</span>
        </div>
      )}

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
        initialTargetSection={pptxTargetSection}
        products={draft.products}
        authHeaders={authHeaders}
        onClose={() => setShowPptxModal(false)}
        onImport={async ({ title, productId, newProduct, slides }) => {
          if (!hasUnsavedChanges) {
            const res = await fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/import-section`, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...authHeaders },
              body: JSON.stringify({
                productId,
                newProduct: newProduct
                  ? {
                      name: newProduct.name,
                      tagline: newProduct.tagline,
                      themeId: newProduct.themeId,
                      slotDurationSec: newProduct.slotDurationSec
                    }
                  : undefined,
                slides
              })
            });
            const json = (await res.json()) as StudioDeckPayload & {
              ok?: boolean;
              productId?: string | null;
              importedCount?: number;
              error?: string;
            };
            if (!res.ok || !json.ok || !json.deck) {
              throw new Error(json.error || "Не удалось импортировать слайды");
            }
            const prevIds = new Set(draft.slides.map((s) => s.id));
            const firstAdded = json.deck.slides.find((s) => !prevIds.has(s.id));
            setDraft(json.deck);
            setDeckMeta(json.meta);
            setLoadedVersion(json.version || loadedVersion + 1);
            setRemoteVersion(json.version || loadedVersion + 1);
            clearDirtyState();
            resetHistory(json.deck);
            setErrorMsg(null);
            setSaveConflict(false);
            if (json.productId) {
              setFocusedProductId(json.productId);
              setCollapsedGroups((prev) => ({ ...prev, [json.productId!]: false }));
            } else {
              setCollapsedGroups((prev) => ({ ...prev, __general__: false }));
            }
            if (firstAdded) setSelectedSlideId(firstAdded.id);
            flashStatus(`Импортировано ${json.importedCount ?? slides.length} сл. («${title}»)`);
            return;
          }

          if (slides[0]) selectFromOutline(slides[0]);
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

      <SectionImportModal
        open={showSectionImportModal}
        deckId={deckId}
        products={draft.products}
        initialTargetSection={sectionImportTarget}
        authHeaders={authHeaders}
        onClose={() => setShowSectionImportModal(false)}
        onOpenPptx={(target) => {
          setPptxTargetSection(target);
          setShowPptxModal(true);
        }}
        onImport={async (payload: SectionImportPayload) => {
          if (hasUnsavedChanges && payload.sourceDeckId) {
            const ok = window.confirm(
              "Чтобы импортировать слайды из другой презентации Studio, сначала сохраним текущие правки. Сохранить сейчас?"
            );
            if (!ok || !(await saveStudioChanges())) {
              throw new Error("Сохраните текущие правки перед импортом из другой презентации Studio");
            }
          }

          if (!hasUnsavedChanges || payload.sourceDeckId) {
            const res = await fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/import-section`, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...authHeaders },
              body: JSON.stringify({
                productId: payload.productId,
                newProduct: payload.newProduct,
                sourceDeckId: payload.sourceDeckId,
                slides: payload.slides,
                polls: payload.polls,
                quizzes: payload.quizzes
              })
            });
            const json = (await res.json()) as StudioDeckPayload & {
              ok?: boolean;
              productId?: string | null;
              importedCount?: number;
              error?: string;
            };
            if (!res.ok || !json.ok || !json.deck) {
              throw new Error(json.error || "Не удалось импортировать презентацию в раздел");
            }
            const prevIds = new Set(draft.slides.map((s) => s.id));
            const firstAdded = json.deck.slides.find((s) => !prevIds.has(s.id));
            setDraft(json.deck);
            setDeckMeta(json.meta);
            setLoadedVersion(json.version || loadedVersion + 1);
            setRemoteVersion(json.version || loadedVersion + 1);
            clearDirtyState();
            resetHistory(json.deck);
            setErrorMsg(null);
            setSaveConflict(false);
            if (json.productId) {
              setFocusedProductId(json.productId);
              setCollapsedGroups((prev) => ({ ...prev, [json.productId!]: false }));
            } else {
              setCollapsedGroups((prev) => ({ ...prev, __general__: false }));
            }
            if (firstAdded) setSelectedSlideId(firstAdded.id);
            flashStatus(`Импортировано ${json.importedCount ?? 0} сл. в раздел`);
            return;
          }

          let newProd: Product | undefined;
          if (payload.newProduct) {
            const nextIdx = draft.products.length + 1;
            const tid: ThemeId =
              payload.newProduct.themeId && payload.newProduct.themeId in MOOD_THEMES
                ? payload.newProduct.themeId
                : "aurora-gold";
            const t = MOOD_THEMES[tid];
            newProd = {
              id: `prod-${Math.random().toString(36).slice(2, 7)}`,
              index: nextIdx,
              code: String(nextIdx).padStart(2, "0"),
              name: payload.newProduct.name,
              tagline: payload.newProduct.tagline || "Импортированный раздел",
              themeId: tid,
              slotDurationSec: payload.newProduct.slotDurationSec || 480,
              theme: {
                accent: t.accent,
                accentText: t.accentText,
                accentSoft: t.accentSoft,
                accentBorder: t.accentBorder,
                accentGlow: t.accentGlow,
                accentGlowStrong: t.accentGlowStrong
              },
              speakerIds: ["spk-01"]
            };
          }
          const slides = payload.slides ?? [];
          if (slides[0]) selectFromOutline(slides[0]);
          if (newProd) {
            setFocusedProductId(newProd.id);
            setCollapsedGroups((prev) => ({ ...prev, [newProd.id]: false }));
          } else if (payload.productId) {
            setFocusedProductId(payload.productId);
            setCollapsedGroups((prev) => ({ ...prev, [payload.productId!]: false }));
          }
          emitStructureOp({
            type: "importSlides",
            productId: payload.productId,
            newProduct: newProd,
            slides,
            polls: payload.polls,
            quizzes: payload.quizzes
          });
          flashStatus(`Импортировано ${slides.length} сл. в раздел`);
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
          pushHistory();
          setDraft({
            ...draft,
            slides: draft.slides.map((s) => (s.id === updated.id ? updated : s))
          });
          queueSlidePatch(updated);
          flashStatus("Слайд обновлён с помощью ИИ");
        }}
        onInsertSlides={({ productId, slides }) => {
          if (slides[0]) selectFromOutline(slides[0]);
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

      {rehearsing && previewSnapshot && selectedSlide && (
        <div
          className="fixed inset-0 z-[120] bg-[#050814] flex flex-col items-center justify-center p-4"
          role="dialog"
          aria-label="Репетиция презентации"
        >
          <div className="w-full max-w-[min(100vw-32px,calc((100vh-96px)*16/9))] shadow-2xl rounded-xl overflow-hidden">
            <StageCanvas
              deck={draft}
              snapshot={{ ...previewSnapshot, currentStepIndex: rehearsalStep }}
              overrideSlide={selectedSlide}
              overrideStepIndex={rehearsalStep}
              enableCurtain={false}
            >
              <SlideRenderer
                deck={draft}
                snapshot={{ ...previewSnapshot, currentStepIndex: rehearsalStep }}
                overrideSlide={selectedSlide}
                overrideStepIndex={rehearsalStep}
                animate
              />
            </StageCanvas>
          </div>
          <div className="mt-4 flex items-center gap-3 bg-white/10 border border-white/15 rounded-full px-4 py-2 text-xs text-white backdrop-blur">
            <button
              type="button"
              disabled={selectedSlideIdx === 0 && rehearsalStep === 0}
              onClick={() => {
                if (rehearsalStep > 0) setRehearsalStep((v) => v - 1);
                else if (selectedSlideIdx > 0) {
                  const prev = draft.slides[selectedSlideIdx - 1];
                  setSelectedSlideId(prev.id);
                  setRehearsalStep(getSlideMaxStep(prev));
                }
              }}
              className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40"
            >
              ← Назад
            </button>
            <span className="font-mono">
              {selectedSlideIdx + 1} / {draft.slides.length}
              {maxStep > 0 ? ` · шаг ${rehearsalStep + 1}/${maxStep + 1}` : ""}
            </span>
            <button
              type="button"
              disabled={selectedSlideIdx + 1 >= draft.slides.length && rehearsalStep >= maxStep}
              onClick={() => {
                if (rehearsalStep < maxStep) setRehearsalStep((v) => v + 1);
                else if (selectedSlideIdx + 1 < draft.slides.length) {
                  setSelectedSlideId(draft.slides[selectedSlideIdx + 1].id);
                  setRehearsalStep(0);
                }
              }}
              className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40"
            >
              Вперёд →
            </button>
            <button
              type="button"
              onClick={() => setRehearsing(false)}
              className="ml-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/30 hover:bg-rose-500/45 text-rose-100"
            >
              <X className="w-3.5 h-3.5" /> Выйти (Esc)
            </button>
          </div>
        </div>
      )}

      {broadcastModalTarget && (
        <BroadcastModal
          deckId={broadcastModalTarget.id}
          deckTitle={broadcastModalTarget.title}
          userLogin={userLogin}
          onClose={() => setBroadcastModalTarget(null)}
          draft={draft}
          jump={id=>{setSelectedSlideId(id);window.scrollTo(0,0)}}
          onEnsureSaved={saveStudioChanges}
          onStatusChange={(info) => setEditorBroadcastInfo(info)}
        />
      )}
    </div>
  );
}
