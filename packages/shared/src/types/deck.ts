import type { BgStyle, ThemeId } from "../framework/themes.js";
import type { PollConfig, QuizConfig } from "./interactive.js";

export interface Speaker {
  id: string;
  name: string;
  role: string;
  initials: string;
  token: string;
  productIds: string[];
}

export interface ProductTheme {
  accent: string;
  accentText: string;
  accentSoft: string;
  accentBorder: string;
  accentGlow: string;
  accentGlowStrong: string;
}

export interface Product {
  id: string;
  index: number; // 1..10
  code: string;  // "01".."10"
  name: string;
  tagline: string;
  themeId?: ThemeId;
  accentOverride?: string;
  bgStyle?: BgStyle;
  slotDurationSec?: number;
  theme: ProductTheme;
  speakerIds: string[];
}

export type CurtainEffect = "spotlights" | "aurora" | "starlight" | "prism";

export interface CurtainConfig {
  opening?: "split" | "lift";
  snow?: boolean;
  musicUrl?: string;
  /** Playback volume in percent (0..100). */
  musicVolume?: number;
  /** Legacy uploads remain associated with their original decks. */
  audienceLogoUrl?: string;
  audienceBackgroundUrl?: string;
  audienceBackgroundColor?: string;
  audienceColor?: string;
  badge: string;
  title: string;
  subtitle: string;
  effect: CurtainEffect;
}

export interface AnchorData {
  eyebrow?: string;
  bigValue: string;
  headline: string;
  subtext?: string;
}

export interface SlideTextStyle {
  family?: "T-Sans" | "Arial" | "Georgia" | "Times New Roman" | "Verdana" | "Courier New";
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
}

export type CardTextStyles = Partial<Record<"title" | "detail" | "value" | "tag", SlideTextStyle>>;

export interface BentoItem {
  textStyles?: CardTextStyles;
  tag?: string;
  title: string;
  value?: string;
  detail: string;
  imageUrl?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
}

export interface BentoData {
  headline: string;
  subtitle?: string;
  spotlightSteps?: boolean;
  revealImagesOnFocus?: boolean;
  revealAllAtEnd?: boolean;
  items: BentoItem[];
}

export type ImageFitMode = "contain" | "cover" | "fill";

/** Unset slides inherit the deck. Zero cuts instantly, "auto" keeps the layout's entrance. */
export type TransitionTime = "auto" | number;

export function transitionTime(value: unknown): TransitionTime {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "auto";
  return value === 0 ? 0 : Math.max(100, Math.min(2000, Math.round(value)));
}

export interface SlideBackgroundImage {
  url: string;
  fit?: ImageFitMode;
  /** Negative values darken the picture, positive values lighten it. */
  tone?: number;
}

export type MediaBackdropMode = "none" | "blur" | "dark" | "light" | "custom";
export type MediaBlendMode = "normal" | "multiply" | "screen" | "lighten";

export interface MediaTreatment {
  backdrop?: MediaBackdropMode;
  backdropColor?: string;
  blendMode?: MediaBlendMode;
  edgeFeather?: number; // 0..35 (%)
  cropZoom?: number;    // 1..1.5
  radius?: number;      // 0..48 (px)
}

export interface VideoPlaybackOptions {
  autoplay?: boolean; // default true
  loop?: boolean;     // default true
  muted?: boolean;    // default true
  controls?: boolean; // default false
}

export interface ChapterDividerData {
  /** Omit to follow the section name. An empty string explicitly hides the title. */
  headline?: string;
  milestone: string;
  statusLabel?: string;
  imageUrl?: string;
  imageFit?: ImageFitMode;
}

export interface HeroOverviewData {
  templateValues?: Record<string, string>;
  quizCorrectIndex?: number | null;
  badge: string;
  headline: string;
  lead: string;
  highlights: string[];
  imageUrl?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  progressiveSteps?: boolean;
}

export interface KpiMetricItem {
  textStyles?: CardTextStyles;
  value: string;
  label: string;
  delta: string;
}

export interface QuarterPoint {
  label: string;
  value: number; // 0..100
}

export interface KpiGridData {
  headline: string;
  metrics: KpiMetricItem[];
  summaryText?: string;
  quarters?: QuarterPoint[];
}

export interface MediaFocusPoint {
  label: string;
  caption?: string;
  x: number;     // 0..100%
  y: number;     // 0..100%
  scale: number; // e.g. 1.6..2.6
}

export interface MediaSlideData {
  headline: string;
  caption?: string;
  tag?: string;
  imageUrl?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  focusPoints?: MediaFocusPoint[];
}

export interface TimelineItem {
  quarter: string;
  title: string;
  detail: string;
  done?: boolean;
}

export interface TimelineData {
  headline: string;
  items: TimelineItem[];
  progressiveSteps?: boolean;
}

export interface FeatureShowcaseData {
  headline: string;
  features: string[];
  impact?: string;
  imageUrl?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  progressiveSteps?: boolean;
  mockupTitle?: string;
  mockupVersion?: string;
  mockupStats?: { label: string; value: string }[];
  mockupPoints?: number[];
}

export interface ComparisonRow {
  metric: string;
  before: string;
  after: string;
  delta: string;
}

export interface ComparisonData {
  headline: string;
  beforeTitle: string;
  afterTitle: string;
  displayMode?: "table" | "toggle";
  rows: ComparisonRow[];
}

export interface SandboxData {
  headline?: string;
  mode: "image" | "video" | "embed" | "html";
  mediaUrl?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  videoOptions?: VideoPlaybackOptions;
  allowScripts?: boolean;
  embedUrl?: string;
  htmlCode?: string;
  caption?: string;
  backgroundColor?: string;
  fullBleed?: boolean;
  showHeader?: boolean;
  showFooter?: boolean;
  showFrame?: boolean;
  showHeadline?: boolean;
  showCaption?: boolean;
  showContent?: boolean;
}

export interface InteractiveStyle {
  background?: "color" | "gradient" | "image" | "video";
  gradientColor?: string;
  backgroundImageUrl?: string;
  backgroundImageFit?: ImageFitMode;
  backgroundImageTone?: number;
  backgroundVideoUrl?: string;
  font?: "system" | "serif" | "mono";
  questionSize?: number;
  textColor?: string;
  bold?: boolean;
  cardColor?: string;
  cardOpacity?: number;
  cardRadius?: number;
  cardBorder?: string;
  winnerColor?: string;
  winnerEffect?: "fill" | "outline" | "glow";
  timer?: "inline" | "right" | "hidden";
  timerSize?: number;
  side?: "auto" | "qr" | "image" | "none";
  sidePosition?: "left" | "right";
  qrSize?: number;
  illustrationUrl?: string;
  animation?: "slide" | "fade" | "none";
  durationMs?: number;
}

export interface InteractiveStageData {
  style?: InteractiveStyle;
  backgroundColor?: string;
  interactiveType: "poll" | "quiz" | "quiz-results";
  interactiveId: string;
  headline: string;
  subtitle: string;
}

export interface SummaryGoal {
  quarter: string;
  title: string;
  detail: string;
}

export interface SummaryNextYearData {
  badge?: string;
  headline: string;
  subtitle: string;
  goals: SummaryGoal[];
  closingNote: string;
  isFinale?: boolean;
}

export interface QuoteData {
  eyebrow?: string;
  quote: string;
  author: string;
  role?: string;
  company?: string;
  avatarUrl?: string;
  imageFit?: ImageFitMode;
}

export interface GalleryItem {
  url: string;
  caption?: string;
  tag?: string;
  fit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
}

export interface GalleryData {
  headline: string;
  subtitle?: string;
  spotlightSteps?: boolean;
  items: GalleryItem[];
}

export interface FunnelStage {
  label: string;
  value: string;
  percent: number;
  conversion?: string;
  note?: string;
}

export interface FunnelData {
  headline: string;
  subtitle?: string;
  progressiveSteps?: boolean;
  stages: FunnelStage[];
}

export interface ChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
  tag?: string;
}

export interface ChartData {
  headline: string;
  subtitle?: string;
  chartType: "bar" | "line" | "donut";
  unit?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  points: ChartPoint[];
  callout?: string;
}

export interface ColumnBlock {
  badge?: string;
  title: string;
  metric?: string;
  points: string[];
  accentTag?: string;
}

export interface ColumnsData {
  headline: string;
  subtitle?: string;
  spotlightSteps?: boolean;
  columns: ColumnBlock[];
}

export interface CanvasElementStyle {
  fontFamily?: string;
  decoration?: string;
  letterSpacing?: number;
  fontSize?: number;
  fontWeight?: "normal" | "bold" | "black";
  fontStyle?: "normal" | "italic";
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
  align?: "left" | "center" | "right";
  opacity?: number;
}

export interface CanvasParagraph {
  align?: CanvasElementStyle["align"];
  lineHeight?: number;
  fixedHeight?: number;
  before?: number;
  after?: number;
  left?: number;
  indent?: number;
  bullet?: string;
  runs: { text: string; style: CanvasElementStyle }[];
}

export interface CanvasElement {
  /** Transparent ink bounds relative to the original editable box. */
  pptxLayer?: { url: string; dx: number; dy: number; w: number; h: number; key: string; sourceUrl?: string };
  id: string;
  name?: string;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  geometry?: "rect" | "ellipse" | "line" | "triangle" | "diamond";
  crop?: { left: number; top: number; right: number; bottom: number };
  textBox?: {
    padding: [number, number, number, number];
    vertical: "top" | "middle" | "bottom";
    nowrap?: boolean;
    paragraphs: CanvasParagraph[];
  };
  columnWidths?: number[];
  rowHeights?: number[];
  cellStyles?: CanvasElementStyle[][];
  chartKind?: "bar" | "line" | "pie" | "donut";
  chartColors?: string[];
  type: "text" | "image" | "video" | "html" | "embed" | "shape" | "table";
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex?: number;
  hidden?: boolean;
  locked?: boolean;
  /** Group identifiers are local to the canvas slide. */
  groupId?: string;
  content?: string;
  imageUrl?: string;
  mediaUrl?: string;
  htmlCode?: string;
  embedUrl?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  videoOptions?: VideoPlaybackOptions;
  allowScripts?: boolean;
  rows?: string[][];
  style?: CanvasElementStyle;
}

export interface CanvasSlideData {
  pptxRender?: {
    source: "PowerPoint" | "LibreOffice" | "PNG";
    referenceUrl?: string;
    backgroundUrl?: string;
    backgroundSource?: string;
    imageSources?: Record<string,string>;
    backgroundKey: string;
    frameKey: string;
    disabled?: boolean;
  };
  headline?: string;
  backgroundColor?: string;
  backgroundMode?: "image" | "video" | "html";
  backgroundImageUrl?: string;
  backgroundVideoUrl?: string;
  backgroundHtmlCode?: string;
  imageFit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  backgroundVideoOptions?: VideoPlaybackOptions;
  allowBackgroundScripts?: boolean;
  fullBleed?: boolean;
  showHeader?: boolean;
  showFooter?: boolean;
  showBackground?: boolean;
  showHeadline?: boolean;
  elements: CanvasElement[];
}

export interface CuestagePackageManifest {
  format: "cuestage-package-1";
  exportedAt: string;
  sourceDeckId: string;
  sourceVersion?: number;
  sourceTitle: string;
  mediaCount: number;
}

export interface DeckRevision {
  version: number;
  title: string;
  savedAt: number;
  slideCount: number;
}

export type SlideLayout =
  | "anchor"
  | "bento"
  | "chapter"
  | "hero"
  | "kpi"
  | "media"
  | "showcase"
  | "timeline"
  | "comparison"
  | "sandbox"
  | "interactive"
  | "summary"
  | "quote"
  | "gallery"
  | "funnel"
  | "chart"
  | "columns"
  | "canvas";

export interface BaseSlide<L extends SlideLayout, D> {
  id: string;
  productId: string | null;
  layout: L;
  design?: import("../framework/designPacks.js").DesignId;
  designLayout?: string;
  themeOverride?: ThemeId;
  accentOverride?: string;
  bgStyle?: BgStyle;
  /** Non-destructive override. Canvas and imported PPTX assets stay in data. */
  backgroundImage?: SlideBackgroundImage;
  transitionMs?: number;
  titleStyle?: SlideTextStyle;
  speakerNotes: string;
  durationSec?: number;
  data: D;
}

export type Slide =
  | BaseSlide<"anchor", AnchorData>
  | BaseSlide<"bento", BentoData>
  | BaseSlide<"chapter", ChapterDividerData>
  | BaseSlide<"hero", HeroOverviewData>
  | BaseSlide<"kpi", KpiGridData>
  | BaseSlide<"media", MediaSlideData>
  | BaseSlide<"showcase", FeatureShowcaseData>
  | BaseSlide<"timeline", TimelineData>
  | BaseSlide<"comparison", ComparisonData>
  | BaseSlide<"sandbox", SandboxData>
  | BaseSlide<"interactive", InteractiveStageData>
  | BaseSlide<"summary", SummaryNextYearData>
  | BaseSlide<"quote", QuoteData>
  | BaseSlide<"gallery", GalleryData>
  | BaseSlide<"funnel", FunnelData>
  | BaseSlide<"chart", ChartData>
  | BaseSlide<"columns", ColumnsData>
  | BaseSlide<"canvas", CanvasSlideData>;

export interface ProductDeckModule {
  product: Product;
  slides: Slide[];
}

export interface PresentationConfig {
  id?: string;
  title: string;
  year: number;
  subtitle: string;
  bgStyle?: BgStyle;
  zoomCleanMode?: boolean;
  transitionMs?: TransitionTime;
  curtain: CurtainConfig;
  directorPin: string;
  stageKey: string;
  publicUrl?: string;
  speakers: Speaker[];
  products: Product[];
  slides: Slide[];
  polls: Record<string, PollConfig>;
  quizzes: Record<string, QuizConfig>;
}

export type PublicPresentationConfig = Omit<PresentationConfig, "directorPin">;

export interface DeckSummary {
  firstSlideLayout?: Slide["designLayout"];
  firstSlideDesign?: import("../framework/designPacks.js").DesignId;
  // Audience-safe copy of the first slide for list previews; absent when too heavy or not drawable.
  coverSlide?: Slide;
  id: string;
  title: string;
  subtitle: string;
  year: number;
  productsCount: number;
  slidesCount: number;
  isActive: boolean;
  updatedAt: number;
  ownerLogin: string;
  sharedWith: string[];
  isPublic: boolean;
  role?: "owner" | "editor" | "public";
  broadcastLive?: boolean;
  broadcastAudienceCount?: number;
}

export interface BroadcastInfo {
  deckId: string;
  isLive: boolean;
  startedAt: number | null;
  audienceCount: number;
  directorKey: string;
  stageUrl: string;
  directorUrl: string;
  joinUrl: string;
}

export type StudioCollection = "slides" | "products";
export type StudioPath = (string | number)[];
export type StudioMutation =
  | { op: "set"; path: StudioPath; value: unknown }
  | { op: "unset"; path: StudioPath }
  | { op: "splice"; path: StudioPath; index: number; count: number; values: unknown[] }
  | { op: "add"; list: "slides"; item: Slide; after: string | null }
  | { op: "add"; list: "products"; item: Product; after: string | null }
  | { op: "remove"; list: StudioCollection; id: string }
  | { op: "move"; list: StudioCollection; id: string; after: string | null };

export interface StudioPatchPayload {
  baseVersion: number;
  exactVersion: true;
  allowIndependentSlides?: boolean;
  patch: StudioMutation[];
}

/** Snapshot requests from existing integrations and older editors. */
export interface StudioSavePayload {
  baseVersion: number;
  /** Live editors rebase pending changes on the client before retrying. */
  exactVersion?: boolean;
  deck: PublicPresentationConfig;
  dirtySlideIds: string[];
  deletedSlideIds: string[];
  dirtyProductIds: string[];
  deletedProductIds: string[];
  metaDirty: boolean;
  structureDirty: boolean;
  interactiveDirty?: boolean;
}

export interface StudioCollaborator {
  socketId: string;
  login: string;
  color: string;
  activeSlideId: string | null;
  joinedAt: number;
}

export interface StudioDeckPayload {
  deck: PublicPresentationConfig;
  meta: DeckSummary;
  version: number;
}

export type StudioStructureOp =
  | { type: "addSlide"; slide: Slide; afterSlideId?: string | null; newPoll?: PollConfig; newQuiz?: QuizConfig }
  | { type: "duplicateSlide"; slideId: string; newSlideId: string }
  | { type: "deleteSlide"; slideId: string }
  | { type: "moveSlide"; slideId: string; targetSlideId: string }
  | { type: "reassignSlide"; slideId: string; productId: string | null }
  | { type: "addProduct"; product: Product; initialSlide: Slide }
  | { type: "moveProduct"; productId: string; direction: -1 | 1 }
  | { type: "deleteProduct"; productId: string }
  | {
      type: "importSlides";
      productId: string | null;
      newProduct?: Product;
      slides: Slide[];
      polls?: Record<string, PollConfig>;
      quizzes?: Record<string, QuizConfig>;
    };

export type PptxImportMode = "transform" | "canvas" | "exact";

export interface PptxPreviewSlide {
  index: number;
  canvasIssues?: { message: string; elementId?: string; media?: "image" | "video" }[];
  sourceIndices?: number[];
  sourceTitle: string;
  speakerNotes: string;
  recommendedMode: PptxImportMode;
  transformSlide: Slide;
  canvasSlide: BaseSlide<"canvas", CanvasSlideData>;
  exactSlide?: BaseSlide<"canvas", CanvasSlideData>;
}

export type AiProviderType = "llm-router" | "openai" | "gemini" | "custom";

export interface AiModelInfo {
  id: string;
  label: string;
  ownedBy?: string;
}

export interface AiConfigPayload {
  provider: AiProviderType;
  apiKey: string;
  baseUrl?: string;
  model?: string;
}
