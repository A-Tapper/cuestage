import type { ProductDeckModule } from "../../types/deck.js";

export const pulseAiModule: ProductDeckModule = {
  product: {
    id: "prod-09",
    index: 9,
    code: "09",
    name: "PulseAI",
    tagline: "Корпоративный AI-ассистент для поддержки, аналитики и разработки",
    theme: {
      accent: "#F43F5E",
      accentText: "#FDA4AF",
      accentSoft: "rgba(244, 63, 94, 0.18)",
      accentBorder: "rgba(244, 63, 94, 0.45)",
      accentGlow: "rgba(244, 63, 94, 0.24)",
      accentGlowStrong: "rgba(244, 63, 94, 0.34)"
    },
    speakerIds: ["spk-09", "spk-12"]
  },
  slides: [
    {
      id: "slide-09-chapter",
      productId: "prod-09",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Всем привет, мы с Павлом представим итоги PulseAI! Этот год стал годом перехода от экспериментов с LLM к реальной экономии часов.",
      data: {
        milestone: "Внедрение корпоративного RAG по базе из 450 000 документов в закрытом контуре",
        statusLabel: "19 AI-агентов в проде"
      }
    },
    {
      id: "slide-09-kpi",
      productId: "prod-09",
      layout: "kpi",
      durationSec: 75,
      speakerNotes: "78% сотрудников пользуются PulseAI каждую неделю, а 62% типовых обращений на первую линию закрываются автоматически.",
      data: {
        headline: "Эффект PulseAI за 2026 год",
        metrics: [
          { value: "78%", label: "Охват сотрудников", delta: "еженедельно (WAU)" },
          { value: "62%", label: "Тикетов решено AI", delta: "1-я линия поддержки" },
          { value: "19", label: "Агентов в проде", delta: "в 7 отделах" },
          { value: "18 000 ч", label: "Экономия времени", delta: "подтверждено" }
        ],
        quarters: [
          { label: "Q1", value: 28 },
          { label: "Q2", value: 52 },
          { label: "Q3", value: 82 },
          { label: "Q4", value: 100 }
        ],
        summaryText: "Все модели работают на собственных GPU-кластерах — данные не покидают периметр."
      }
    },
    {
      id: "slide-09-poll",
      productId: "prod-09",
      layout: "interactive",
      durationSec: 80,
      speakerNotes: "Павел подхватывает микрофон: хотим узнать у всех слушателей, какой AI-сценарий нужен вам в 2027 году в первую очередь.",
      data: {
        interactiveType: "poll",
        interactiveId: "poll-ai-2027",
        headline: "Куда направить AI-фокус в 2027?",
        subtitle: "Голос каждого поможет расставить приоритеты роадмапа PulseAI"
      }
    }
  ]
};
