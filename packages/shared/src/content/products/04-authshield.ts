import type { ProductDeckModule } from "../../types/deck.js";

export const authShieldModule: ProductDeckModule = {
  product: {
    id: "prod-04",
    index: 4,
    code: "04",
    name: "AuthShield",
    tagline: "Бесшовный SSO, Passkeys и контроль доступа Zero-Trust",
    themeId: "obsidian-amber",
    slotDurationSec: 480,
    theme: {
      accent: "#8B5CF6",
      accentText: "#C4B5FD",
      accentSoft: "rgba(139, 92, 246, 0.18)",
      accentBorder: "rgba(139, 92, 246, 0.45)",
      accentGlow: "rgba(139, 92, 246, 0.24)",
      accentGlowStrong: "rgba(139, 92, 246, 0.34)"
    },
    speakerIds: ["spk-04"]
  },
  slides: [
    {
      id: "slide-04-chapter",
      productId: "prod-04",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "AuthShield в 2026 году избавил наших пользователей от паролей и SMS-кодов. Показываю, как мы прошли этот путь.",
      data: {
        milestone: "Внедрение биометрических Passkeys для 85% активных пользователей экосистемы",
        statusLabel: "Zero-Trust Ready"
      }
    },
    {
      id: "slide-04-timeline",
      productId: "prod-04",
      layout: "timeline",
      durationSec: 80,
      speakerNotes: "За 4 квартала мы прошли путь от единого SSO до полной аппаратной биометрии и динамических политик риска.",
      data: {
        headline: "Вехи безопасности 2026",
        progressiveSteps: true,
        items: [
          {
            quarter: "Q1",
            title: "Единый SSO во всех 10 продуктах",
            detail: "Пользователи входят один раз — бесшовный переход между сервисами.",
            done: true
          },
          {
            quarter: "Q2",
            title: "Запуск Passkeys & WebAuthn",
            detail: "Вход по Face ID / Touch ID за 0.8 секунды без SMS-затрат.",
            done: true
          },
          {
            quarter: "Q3",
            title: "Адаптивный MFA по профилю риска",
            detail: "Дополнительная проверка срабатывает только при аномалиях.",
            done: true
          },
          {
            quarter: "Q4",
            title: "Аудит-центр для корпоративных админов",
            detail: "Экспорт логов доступа в SIEM в реальном времени.",
            done: true
          }
        ]
      }
    }
  ]
};
