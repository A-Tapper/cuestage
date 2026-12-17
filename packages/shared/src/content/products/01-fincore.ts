import type { ProductDeckModule } from "../../types/deck.js";

export const finCoreModule: ProductDeckModule = {
  product: {
    id: "prod-01",
    index: 1,
    code: "01",
    name: "FinCore",
    tagline: "Единое платёжное ядро и мгновенный биллинг",
    themeId: "aurora-gold",
    slotDurationSec: 480,
    theme: {
      accent: "#6366F1",
      accentText: "#A5B4FC",
      accentSoft: "rgba(99, 102, 241, 0.18)",
      accentBorder: "rgba(99, 102, 241, 0.45)",
      accentGlow: "rgba(99, 102, 241, 0.24)",
      accentGlowStrong: "rgba(99, 102, 241, 0.34)"
    },
    speakerIds: ["spk-01", "spk-11"]
  },
  slides: [
    {
      id: "slide-01-chapter",
      productId: "prod-01",
      layout: "chapter",
      durationSec: 60,
      speakerNotes: "Коллеги, привет! Открываем продуктовый блок с FinCore. В этом году мы полностью пересобрали расчётное ядро — переключите слайд, чтобы показать ключевые цифры.",
      data: {
        milestone: "Запуск мультивалютного расчётного шлюза без единой минуты даунтайма",
        statusLabel: "В продакшне"
      }
    },
    {
      id: "slide-01-bento",
      productId: "prod-01",
      layout: "bento",
      durationSec: 90,
      speakerNotes: "Нажимайте «Вперёд», чтобы по очереди подсвечивать 4 главных достижения FinCore эффектом прожектора.",
      data: {
        headline: "4 опоры платёжного ядра",
        subtitle: "Переключайте шаги, чтобы сфокусироваться на каждой карточке",
        spotlightSteps: true,
        items: [
          { tag: "01", title: "14 валют", value: "24/7", detail: "Мгновенная сверка расчётов в реальном времени" },
          { tag: "02", title: "Антифрод", value: "-74%", detail: "Графовая модель отсекает риски до авторизации" },
          { tag: "03", title: "Скорость", value: "42 мс", detail: "Средний отклик процессинга в пиковой нагрузке" },
          { tag: "04", title: "Эффект", value: "140 млн ₽", detail: "Подтверждённая экономия комиссий и ручных сверок" }
        ]
      }
    },
    {
      id: "slide-01-kpi",
      productId: "prod-01",
      layout: "kpi",
      durationSec: 90,
      speakerNotes: "Главное достижение года — 99.99% SLA при росте транзакций на 132%. При этом средний отклик шлюза сократился до 42 мс.",
      data: {
        headline: "Финансовое ядро в цифрах",
        metrics: [
          { value: "+132%", label: "Объём транзакций", delta: "+41% к плану" },
          { value: "99.99%", label: "Доступность SLA", delta: "0 критичных сбоев" },
          { value: "38", label: "Релизов за год", delta: "раз в 9 дней" },
          { value: "42 мс", label: "Средний отклик", delta: "в 2.8× быстрее" }
        ],
        quarters: [
          { label: "Q1", value: 42 },
          { label: "Q2", value: 64 },
          { label: "Q3", value: 81 },
          { label: "Q4", value: 100 }
        ],
        summaryText: "Сократили закрытие расчётного периода для корпоративных клиентов с 3 дней до 18 минут."
      }
    },
    {
      id: "slide-01-showcase",
      productId: "prod-01",
      layout: "showcase",
      durationSec: 90,
      speakerNotes: "На экране новая консоль сверки FinCore. Графовый антифрод отсекает подозрительные цепочки ещё до авторизации платежа.",
      data: {
        headline: "Что нового в платформе FinCore",
        features: [
          "Мгновенная сверка расчётов в 14 валютах в реальном времени",
          "Автоматический антифрод нового поколения на графах",
          "Снижение ручных операций финансовой команды на 74%"
        ],
        impact: "Экономия свыше 140 млн ₽ за счёт снижения фрода и комиссионных издержек.",
        mockupTitle: "fincore.internal / ledger-v5",
        mockupVersion: "v5.4 Live",
        mockupStats: [
          { label: "Статус шлюза", value: "Healthy" },
          { label: "TPS пик", value: "8 450" },
          { label: "Точность сверки", value: "100%" }
        ],
        mockupPoints: [18, 28, 35, 48, 56, 72, 85, 96]
      }
    }
  ]
};
