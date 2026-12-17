import type { ProductDeckModule } from "../../types/deck.js";

export const cloudPulseModule: ProductDeckModule = {
  product: {
    id: "prod-03",
    index: 3,
    code: "03",
    name: "CloudPulse",
    tagline: "Наблюдаемость и аналитика инфраструктуры в реальном времени",
    theme: {
      accent: "#06B6D4",
      accentText: "#67E8F9",
      accentSoft: "rgba(6, 182, 212, 0.18)",
      accentBorder: "rgba(6, 182, 212, 0.45)",
      accentGlow: "rgba(6, 182, 212, 0.24)",
      accentGlowStrong: "rgba(6, 182, 212, 0.34)"
    },
    speakerIds: ["spk-03"]
  },
  slides: [
    {
      id: "slide-03-chapter",
      productId: "prod-03",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Привет всем! Я Алексей, и сейчас за пару минут покажу, как CloudPulse помог инженерным командам спать спокойнее.",
      data: {
        milestone: "Единый дашборд телеметрии на 1.2 млн событий в секунду с авто-корреляцией",
        statusLabel: "В продакшне"
      }
    },
    {
      id: "slide-03-kpi",
      productId: "prod-03",
      layout: "kpi",
      durationSec: 75,
      speakerNotes: "Рост активных команд составил 148%, а среднее время восстановления сервисов снизилось с 27 до 6 минут.",
      data: {
        headline: "CloudPulse в цифрах 2026",
        metrics: [
          { value: "+148%", label: "Активных команд", delta: "1 420 инженеров" },
          { value: "99.98%", label: "Стабильность SLA", delta: "+0.14 п.п. за год" },
          { value: "42", label: "Продуктовых релиза", delta: "3.5 в месяц" },
          { value: "×3.2", label: "Скорость запросов", delta: "новый движок" }
        ],
        quarters: [
          { label: "Q1", value: 36 },
          { label: "Q2", value: 58 },
          { label: "Q3", value: 79 },
          { label: "Q4", value: 100 }
        ],
        summaryText: "Среднее время восстановления инцидентов сократилось с 27 до 6 минут благодаря корневому анализу."
      }
    },
    {
      id: "slide-03-interactive-poll",
      productId: "prod-03",
      layout: "interactive",
      durationSec: 90,
      speakerNotes: "Коллеги, самое время спросить зал! Отсканируйте QR-код справа или откройте ссылку в чате Zoom — выберите, что важнее всего для вашей команды.",
      data: {
        interactiveType: "poll",
        interactiveId: "poll-cloudpulse",
        headline: "Живой опрос аудитории",
        subtitle: "Проголосуйте со смартфона — результаты обновляются в Zoom мгновенно"
      }
    }
  ]
};
