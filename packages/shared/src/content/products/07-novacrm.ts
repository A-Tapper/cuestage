import type { ProductDeckModule } from "../../types/deck.js";

export const novaCrmModule: ProductDeckModule = {
  product: {
    id: "prod-07",
    index: 7,
    code: "07",
    name: "NovaCRM",
    tagline: "Интеллектуальное управление воронкой и сделками Enterprise",
    themeId: "sand-ink",
    slotDurationSec: 480,
    theme: {
      accent: "#F59E0B",
      accentText: "#FCD34D",
      accentSoft: "rgba(245, 158, 11, 0.18)",
      accentBorder: "rgba(245, 158, 11, 0.45)",
      accentGlow: "rgba(245, 158, 11, 0.22)",
      accentGlowStrong: "rgba(245, 158, 11, 0.34)"
    },
    speakerIds: ["spk-07"]
  },
  slides: [
    {
      id: "slide-07-chapter",
      productId: "prod-07",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Артём на связи! В NovaCRM мы убрали рутинное заполнение карточек и дали продавцам время продавать.",
      data: {
        milestone: "Полный редизайн рабочего места менеджера и ML-прогноз закрытия сделок",
        statusLabel: "Выбор продаж"
      }
    },
    {
      id: "slide-07-showcase",
      productId: "prod-07",
      layout: "showcase",
      durationSec: 80,
      speakerNotes: "Посмотрите на рабочее место менеджера: саммари созвона попадает в CRM автоматически сразу после Zoom.",
      data: {
        headline: "Новое рабочее пространство продаж",
        features: [
          "Автоматическая расшифровка созвонов и заполнение карточки сделки",
          "Конструктор коммерческих предложений с живым трекингом просмотров",
          "Сквозная интеграция с ERP и юридическим согласованием"
        ],
        impact: "Команды продаж закрыли на 29% больше сделок тем же составом, экономя 4.6 часа в неделю на менеджера.",
        mockupTitle: "novacrm.internal / pipeline-2026",
        mockupVersion: "v3.9 Pro",
        mockupStats: [
          { label: "Точность прогноза", value: "91%" },
          { label: "Цикл сделки", value: "-11 дней" },
          { label: "Рост закрытий", value: "+29%" }
        ],
        mockupPoints: [24, 34, 46, 54, 68, 76, 89, 100]
      }
    }
  ]
};
