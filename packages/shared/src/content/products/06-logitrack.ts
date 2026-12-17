import type { ProductDeckModule } from "../../types/deck.js";

export const logiTrackModule: ProductDeckModule = {
  product: {
    id: "prod-06",
    index: 6,
    code: "06",
    name: "LogiTrack",
    tagline: "Интеллектуальная маршрутизация и контроль цепочек поставок",
    theme: {
      accent: "#14B8A6",
      accentText: "#5EEAD4",
      accentSoft: "rgba(20, 184, 166, 0.18)",
      accentBorder: "rgba(20, 184, 166, 0.45)",
      accentGlow: "rgba(20, 184, 166, 0.24)",
      accentGlowStrong: "rgba(20, 184, 166, 0.34)"
    },
    speakerIds: ["spk-06"]
  },
  slides: [
    {
      id: "slide-06-chapter",
      productId: "prod-06",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Открываем вторую половину презентации продуктом LogiTrack. Покажем, как алгоритмы сэкономили тысячи километров пробега.",
      data: {
        milestone: "Запуск динамической перемаршрутизации в реальном времени для 12 000 курьеров",
        statusLabel: "Масштабировано"
      }
    },
    {
      id: "slide-06-kpi",
      productId: "prod-06",
      layout: "kpi",
      durationSec: 75,
      speakerNotes: "Точность прогноза прибытия достигла 96.4%, а холостой пробег сократился на 21%.",
      data: {
        headline: "Эффективность доставок 2026",
        metrics: [
          { value: "96.4%", label: "Точность ETA", delta: "+8.2 п.п. за год" },
          { value: "-21%", label: "Холостой пробег", delta: "умная группировка" },
          { value: "12 400", label: "Активных бортов", delta: "×2.1 к 2025 году" },
          { value: "18 мин", label: "Средний слот", delta: "было 45 минут" }
        ],
        quarters: [
          { label: "Q1", value: 44 },
          { label: "Q2", value: 62 },
          { label: "Q3", value: 84 },
          { label: "Q4", value: 100 }
        ],
        summaryText: "Модель пересчитывает оптимальные маршруты каждые 90 секунд, удерживая опоздания ниже 1.5%."
      }
    }
  ]
};
