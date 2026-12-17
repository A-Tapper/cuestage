import type { ProductDeckModule } from "../../types/deck.js";

export const dataStreamModule: ProductDeckModule = {
  product: {
    id: "prod-02",
    index: 2,
    code: "02",
    name: "DataStream",
    tagline: "Потоковая шина событий и корпоративное хранилище данных",
    themeId: "graphite-electric",
    slotDurationSec: 480,
    theme: {
      accent: "#3B82F6",
      accentText: "#93C5FD",
      accentSoft: "rgba(59, 130, 246, 0.18)",
      accentBorder: "rgba(59, 130, 246, 0.45)",
      accentGlow: "rgba(59, 130, 246, 0.24)",
      accentGlowStrong: "rgba(59, 130, 246, 0.34)"
    },
    speakerIds: ["spk-02"]
  },
  slides: [
    {
      id: "slide-02-chapter",
      productId: "prod-02",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Переходим к DataStream — нервной системе наших данных. Расскажу, как мы перешли от ночных батчей к потоковой аналитике.",
      data: {
        milestone: "Перевод всех 10 продуктов на единую шину событий с задержкой < 200 мс",
        statusLabel: "Запущено в Q3"
      }
    },
    {
      id: "slide-02-comparison",
      productId: "prod-02",
      layout: "comparison",
      durationSec: 90,
      speakerNotes: "Обратите внимание на контраст с прошлым годом: аналитики получают свежие витрины за секунды вместо ожидания утренней выгрузки.",
      data: {
        headline: "Эволюция платформы данных",
        beforeTitle: "2025 · Ночные батчи",
        afterTitle: "2026 · Потоковый Real-Time",
        displayMode: "toggle",
        rows: [
          { metric: "Свежесть витрин BI", before: "6–12 часов", after: "1.8 секунды", delta: "×12 000 быстрее" },
          { metric: "Пропускная способность", before: "180 тыс/сек", after: "1.4 млн/сек", delta: "+677%" },
          { metric: "Стоимость хранения 1 ТБ", before: "$145 / мес", after: "$62 / мес", delta: "-57% затрат" },
          { metric: "Подключение источника", before: "2 недели", after: "15 минут", delta: "Self-service UI" }
        ]
      }
    }
  ]
};
