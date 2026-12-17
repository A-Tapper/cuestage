import type { ProductDeckModule } from "../../types/deck.js";

export const devPortalModule: ProductDeckModule = {
  product: {
    id: "prod-08",
    index: 8,
    code: "08",
    name: "DevPortal",
    tagline: "Внутренняя платформа разработчика и единый каталог сервисов",
    themeId: "midnight-rose",
    slotDurationSec: 480,
    theme: {
      accent: "#EC4899",
      accentText: "#F9A8D4",
      accentSoft: "rgba(236, 72, 153, 0.18)",
      accentBorder: "rgba(236, 72, 153, 0.45)",
      accentGlow: "rgba(236, 72, 153, 0.22)",
      accentGlowStrong: "rgba(236, 72, 153, 0.34)"
    },
    speakerIds: ["spk-08"]
  },
  slides: [
    {
      id: "slide-08-chapter",
      productId: "prod-08",
      layout: "chapter",
      durationSec: 45,
      speakerNotes: "Передаём слово платформенной команде! DevPortal стал единой точкой входа для всех инженеров компании.",
      data: {
        milestone: "Золотые шаблоны сервисов: от идеи до деплоя в production за 12 минут",
        statusLabel: "94% Adoption"
      }
    },
    {
      id: "slide-08-hero",
      productId: "prod-08",
      layout: "hero",
      durationSec: 75,
      speakerNotes: "DevPortal объединил документацию, CI/CD-шаблоны и квоты Kubernetes — первый коммит в прод теперь занимает 4 часа вместо 5 дней.",
      data: {
        badge: "Developer Experience · 2026",
        headline: "Единая платформа инженеров",
        lead: "Собрали каталог сервисов, готовые CI/CD-пайплайны и автоматический онбординг в одном интерфейсе без переключений между инструментами.",
        highlights: [
          "Время первого деплоя нового сотрудника сократилось с 5 дней до 4 часов",
          "94% микросервисов компании переведены на единые стандарты наблюдаемости",
          "Более 60 шаблонов инфраструктуры запускаются в один клик"
        ]
      }
    },
    {
      id: "slide-08-sandbox",
      productId: "prod-08",
      layout: "sandbox",
      durationSec: 60,
      speakerNotes: "Пример «Свободного холста»: сюда можно вставить любой кастомный HTML, прототип из Figma или короткое демо-видео без звука.",
      data: {
        headline: "Свободный холст · Шаблон сервиса",
        mode: "html",
        htmlCode: "<div style='height:100%;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;color:#f8fafc;'><div style='display:grid;grid-template-columns:repeat(3,1fr);gap:20px;width:92%;'><div style='background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:16px;padding:24px;'><div style='font-size:12px;color:#fda4af;text-transform:uppercase;letter-spacing:0.1em;'>Шаг 1</div><div style='font-size:24px;font-weight:800;margin-top:8px;'>Golden Template</div><div style='font-size:14px;opacity:0.78;margin-top:6px;'>Выбор стека и репозитория за 30 секунд</div></div><div style='background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:16px;padding:24px;'><div style='font-size:12px;color:#fda4af;text-transform:uppercase;letter-spacing:0.1em;'>Шаг 2</div><div style='font-size:24px;font-weight:800;margin-top:8px;'>Auto CI/CD</div><div style='font-size:14px;opacity:0.78;margin-top:6px;'>Готовые проверки, секреты и мониторинг</div></div><div style='background:rgba(244,63,94,0.18);border:1px solid rgba(253,164,175,0.5);border-radius:16px;padding:24px;'><div style='font-size:12px;color:#fda4af;text-transform:uppercase;letter-spacing:0.1em;'>Шаг 3</div><div style='font-size:24px;font-weight:800;margin-top:8px;'>Production</div><div style='font-size:14px;opacity:0.88;margin-top:6px;'>Первый деплой через 12 минут</div></div></div></div>",
        caption: "Пример встроенного HTML-холста внутри единого каркаса презентации"
      }
    }
  ]
};
