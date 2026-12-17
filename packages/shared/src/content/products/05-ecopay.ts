import type { ProductDeckModule } from "../../types/deck.js";

export const ecoPayModule: ProductDeckModule = {
  product: {
    id: "prod-05",
    index: 5,
    code: "05",
    name: "EcoPay",
    tagline: "Удобная оплата в один клик и B2B-лояльность",
    themeId: "daylight-emerald",
    slotDurationSec: 480,
    theme: {
      accent: "#10B981",
      accentText: "#6EE7B7",
      accentSoft: "rgba(16, 185, 129, 0.18)",
      accentBorder: "rgba(16, 185, 129, 0.45)",
      accentGlow: "rgba(16, 185, 129, 0.24)",
      accentGlowStrong: "rgba(16, 185, 129, 0.32)"
    },
    speakerIds: ["spk-05"]
  },
  slides: [
    {
      id: "slide-05-chapter",
      productId: "prod-05",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Всем привет! В EcoPay мы сфокусировались на скорости оплаты и повторных продажах — вот что получилось.",
      data: {
        milestone: "Переход на мгновенный чекаут в один клик за 1.4 секунды по всей партнёрской сети",
        statusLabel: "Рекорд конверсии"
      }
    },
    {
      id: "slide-05-hero",
      productId: "prod-05",
      layout: "hero",
      durationSec: 75,
      speakerNotes: "Главный итог: конверсия в мобайле выросла на 18 процентных пунктов, а CSAT держится на отметке 4.92 из 5.",
      data: {
        badge: "Прорыв года в мобайле",
        headline: "Оплата быстрее, чем моргнуть",
        lead: "Мы убрали 4 лишних шага на форме оплаты, добавили корпоративные лимиты и персональные сценарии кэшбэка для B2B-клиентов.",
        highlights: [
          "Время чекаута сократилось с 6.2 до 1.4 секунды",
          "Доля повторных покупок выросла на +37% за первые 60 дней",
          "31 крупная интеграция с ритейлом и SaaS-платформами",
          "Оценка удовлетворённости клиентов (CSAT): 4.92 / 5.0"
        ]
      }
    },
    {
      id: "slide-05-quiz",
      productId: "prod-05",
      layout: "interactive",
      durationSec: 90,
      speakerNotes: "Небольшая встряска на экваторе презентации! Режиссёр запускает мини-квиз — проверяем, кто внимательнее всех слушал первую пятёрку продуктов.",
      data: {
        interactiveType: "quiz",
        interactiveId: "quiz-midshow",
        headline: "Экватор-квиз · Блок 01–05",
        subtitle: "Скорость правильного ответа приносит дополнительные баллы в рейтинг!"
      }
    }
  ]
};
