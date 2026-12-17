import type { ProductDeckModule } from "../../types/deck.js";

export const mobileHubModule: ProductDeckModule = {
  product: {
    id: "prod-10",
    index: 10,
    code: "10",
    name: "MobileHub",
    tagline: "Флагманское мобильное супер-приложение для клиентов и сотрудников",
    theme: {
      accent: "#A855F7",
      accentText: "#D8B4FE",
      accentSoft: "rgba(168, 85, 247, 0.18)",
      accentBorder: "rgba(168, 85, 247, 0.45)",
      accentGlow: "rgba(168, 85, 247, 0.24)",
      accentGlowStrong: "rgba(168, 85, 247, 0.34)"
    },
    speakerIds: ["spk-10"]
  },
  slides: [
    {
      id: "slide-10-chapter",
      productId: "prod-10",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Завершаем парад продуктов десятым блоком — MobileHub! Рассказываю, как мы объединили все сервисы в одном карманном приложении.",
      data: {
        milestone: "Преодолели планку в 2.4 млн MAU с рейтингом 4.9 в App Store и Google Play",
        statusLabel: "Финал обзора продуктов"
      }
    },
    {
      id: "slide-10-summary",
      productId: "prod-10",
      layout: "summary",
      durationSec: 75,
      speakerNotes: "И вот наши горизонты на 2027 год: офлайн-режим, мгновенные push-сценарии и единая дизайн-система на базе Compose & SwiftUI.",
      data: {
        headline: "Траектория MobileHub на 2027",
        subtitle: "Четыре приоритета мобильной платформы",
        goals: [
          { quarter: "Q1 2027", title: "Офлайн-синхронизация", detail: "Работа ключевых форм и чеков без стабильного интернета." },
          { quarter: "Q2 2027", title: "Мини-приложения команд", detail: "Любой продукт выпускает модуль в MobileHub за 1 спринт." },
          { quarter: "Q3 2027", title: "Голосовой AI-помощник", detail: "Нативная интеграция с PulseAI для быстрых команд на ходу." },
          { quarter: "Q4 2027", title: "3.5 млн MAU", detail: "Выход на международные рынки и локализация на 6 языков." }
        ],
        closingNote: "Спасибо всем 10 командам за плотную интеграцию в течение всего года!"
      }
    }
  ]
};
