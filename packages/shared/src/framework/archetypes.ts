import { originalSteps, getOriginalLayout } from "./designPacks.js";
import type { Slide, SlideLayout } from "../types/deck.js";
import type { PollConfig, QuizConfig } from "../types/interactive.js";

export type ArchetypeCategory = "Фокус" | "Данные" | "Медиа" | "Интерактив" | "Свободный холст";

export interface SlideArchetypeMeta {
  layout: SlideLayout;
  label: string;
  category: ArchetypeCategory;
  description: string;
  kind?: "poll" | "quiz" | "quiz-results";
}

export const SLIDE_ARCHETYPES: SlideArchetypeMeta[] = [
  {
    layout: "anchor",
    label: "Якорь внимания",
    category: "Фокус",
    description: "Одна гигантская цифра или тезис — идеальный старт или контрастная пауза"
  },
  {
    layout: "chapter",
    label: "Заставка главы",
    category: "Фокус",
    description: "Крупный номер, название раздела и главная веха"
  },
  {
    layout: "hero",
    label: "Ключевая идея",
    category: "Фокус",
    description: "Заголовок, лид, тезисы (с пошаговым раскрытием) и опциональное фото"
  },
  {
    layout: "bento",
    label: "Bento-сетка",
    category: "Данные",
    description: "1–8 карточек, которые по клику подсвечиваются эффектом прожектора"
  },
  {
    layout: "kpi",
    label: "Цифры KPI",
    category: "Данные",
    description: "Анимированные счётчики метрик и квартальная динамика"
  },
  {
    layout: "comparison",
    label: "Было → Стало",
    category: "Данные",
    description: "Таблица или живое переключение состояний на одной сетке"
  },
  {
    layout: "timeline",
    label: "Дорожная карта",
    category: "Данные",
    description: "Пошаговая хронология по кварталам или этапам"
  },
  {
    layout: "media",
    label: "Картинка + Зум",
    category: "Медиа",
    description: "Крупный визуал с точками наезда камеры (Zoom / Pan)"
  },
  {
    layout: "showcase",
    label: "Демо продукта",
    category: "Медиа",
    description: "Сплит: тезисы слева, картинка или график телеметрии справа"
  },
  {
    layout: "sandbox",
    label: "Свободный холст",
    category: "Свободный холст",
    description: "Зацикленное видео, iframe (Figma/дашборд), кастомный HTML или мем"
  },
  {
    layout: "interactive",
    label: "Живой опрос",
    category: "Интерактив",
    description: "Голосование зрителей со смартфона в реальном времени",
    kind: "poll"
  },
  {
    layout: "interactive",
    label: "Мини-квиз",
    category: "Интерактив",
    description: "Вопрос викторины с таймером (можно объединить в серию)",
    kind: "quiz"
  },
  {
    layout: "interactive",
    label: "Итоги квиза",
    category: "Интерактив",
    description: "Финальный рейтинг и баллы участников по выбранному квизу",
    kind: "quiz-results"
  },
  {
    layout: "summary",
    label: "Планы и выводы",
    category: "Фокус",
    description: "Финальный слайд-артефакт с целями или выводами"
  },
  {
    layout: "quote",
    label: "Цитата / Мнение",
    category: "Фокус",
    description: "Крупное высказывание клиента, лидера или команды с атрибуцией и портретом"
  },
  {
    layout: "columns",
    label: "Колонки (1–4 блока)",
    category: "Фокус",
    description: "1–4 равноправных смысловых блока с цифрами, списками и акцентом по шагам"
  },
  {
    layout: "funnel",
    label: "Воронка / Процесс",
    category: "Данные",
    description: "Поэтапная воронка или процесс с полосами конверсии и пошаговым раскрытием"
  },
  {
    layout: "chart",
    label: "График / Диаграмма",
    category: "Данные",
    description: "Столбчатая, линейная или кольцевая диаграмма прямо на слайде"
  },
  {
    layout: "gallery",
    label: "Галерея (1–4 фото)",
    category: "Медиа",
    description: "1–4 изображения с подписями и масштабированием без обрезки"
  },
  {
    layout: "canvas",
    label: "Редактируемый холст",
    category: "Свободный холст",
    description: "Свободное размещение текстов, картинок, плашек и таблиц или импорт PPTX"
  }
];

export function getSlideMaxStep(slide: Slide | undefined): number {
  if (!slide) return 0;

  switch (slide.layout) {
    case "bento": {
      if (slide.data.spotlightSteps === false) return 0;
      const hasRevealFlow =
        Boolean(slide.data.revealImagesOnFocus) &&
        slide.data.items.some((item) => Boolean(item?.imageUrl));
      return slide.data.items.length + (hasRevealFlow && slide.data.revealAllAtEnd !== false ? 1 : 0);
    }
    case "comparison":
      return slide.data.displayMode === "toggle" ? 1 : 0;
    case "media":
      return slide.data.focusPoints?.length ?? 0;
    case "hero":
      if (getOriginalLayout(slide.designLayout)) return originalSteps(slide.designLayout);
      if (typeof slide.data.quizCorrectIndex === "number") return 1;
      return slide.data.progressiveSteps
        ? slide.data.highlights.filter((h) => h?.trim().length > 0).length
        : 0;
    case "showcase":
      return slide.data.progressiveSteps
        ? slide.data.features.filter((f) => f?.trim().length > 0).length
        : 0;
    case "timeline":
      return slide.data.progressiveSteps ? slide.data.items.length : 0;
    case "gallery":
      return slide.data.spotlightSteps ? Math.min(4, slide.data.items.length) : 0;
    case "funnel":
      return slide.data.progressiveSteps !== false ? Math.min(7, slide.data.stages.length) : 0;
    case "columns":
      return slide.data.spotlightSteps ? Math.min(4, slide.data.columns.length) : 0;
    default:
      return 0;
  }
}

export function getSlideGuardrailWarnings(slide: Slide): string[] {
  const warnings: string[] = [];

  if ("headline" in slide.data && slide.data.headline && slide.data.headline.length > 68) {
    warnings.push("Заголовок длиннее 68 символов — на экране 13\" в Zoom он будет переноситься на 3+ строки.");
  }

  if (slide.layout === "hero") {
    if (slide.data.lead.length > 200) {
      warnings.push("Подзаголовок длиннее 200 символов — лучше сократить до 1–2 ёмких предложений.");
    }
    if (slide.data.highlights.length > 5) {
      warnings.push("Больше 5 тезисов на слайде рассеивают внимание зрителей.");
    }
  }

  if (slide.layout === "bento" && slide.data.items.length > 8) {
    warnings.push("В Bento-сетке рекомендуется не более 8 карточек для высокой читаемости.");
  }

  if (slide.layout === "kpi" && slide.data.metrics.length > 6) {
    warnings.push("На одном слайде KPI лучше размещать до 6 показателей.");
  }

  if (slide.layout === "summary" && slide.data.goals.length > 8) {
    warnings.push("Для слайда «Планы и выводы» оптимально до 8 блоков, чтобы текст оставался крупным.");
  }

  if (slide.layout === "showcase" && slide.data.features.filter((f) => f.trim().length > 0).length > 5) {
    warnings.push("Для сплит-слайда оптимально 3–5 тезисов.");
  }

  if (slide.layout === "quote" && slide.data.quote.length > 220) {
    warnings.push("Цитата длиннее 220 символов — на слайде лучше оставить самое ёмкое высказывание.");
  }

  if (slide.layout === "gallery" && slide.data.items.length > 4) {
    warnings.push("В галерее лучше показывать 1–4 изображения, чтобы сохранить крупный размер.");
  }

  if (slide.layout === "funnel" && slide.data.stages.length > 7) {
    warnings.push("Для воронки оптимально 3–7 этапов.");
  }

  if (slide.layout === "columns" && slide.data.columns.length > 4) {
    warnings.push("На широком слайде лучше размещать до 4 колонок.");
  }

  if (slide.layout === "chart" && slide.data.points.length > 8) {
    warnings.push("Более 8 точек на диаграмме усложняют чтение в Zoom.");
  }

  return warnings;
}

export function createDefaultSlide(
  productId: string | null,
  layout: SlideLayout,
  kind?: "poll" | "quiz" | "quiz-results"
): { slide: Slide; newPoll?: PollConfig; newQuiz?: QuizConfig } {
  const uid = Math.random().toString(36).slice(2, 7);
  const id = `slide-${productId ?? "deck"}-${uid}`;

  switch (layout) {
    case "anchor":
      return {
        slide: {
          id,
          productId,
          layout: "anchor",
          speakerNotes: "Сделайте паузу на 2 секунды, чтобы зал считал главную цифру.",
          data: {
            eyebrow: "Главный фокус",
            bigValue: "×3.4",
            headline: "Ускорение ключевого сценария",
            subtext: "За счёт полной переработки архитектуры в 2026 году"
          }
        }
      };
    case "bento":
      return {
        slide: {
          id,
          productId,
          layout: "bento",
          speakerNotes: "Нажимайте «Вперёд», чтобы прожектором подсвечивать каждую карточку по очереди.",
          data: {
            headline: "Ключевые направления блока",
            subtitle: "4 фокуса, которые дали максимальный результат",
            spotlightSteps: true,
            items: [
              { tag: "01", title: "Скорость", value: "42 мс", detail: "Сократили задержку отклика ядра" },
              { tag: "02", title: "Надёжность", value: "99.99%", detail: "Ноль критических инцидентов за год" },
              { tag: "03", title: "Масштаб", value: "×2.5", detail: "Рост активной нагрузки без доп. серверов" },
              { tag: "04", title: "Эффект", value: "+140 млн ₽", detail: "Подтверждённая экономия бизнеса" }
            ]
          }
        }
      };
    case "chapter":
      return {
        slide: {
          id,
          productId,
          layout: "chapter",
          speakerNotes: "Вступительный слайд раздела.",
          data: { milestone: "Главное достижение года", statusLabel: "В продакшне" }
        }
      };
    case "media":
      return {
        slide: {
          id,
          productId,
          layout: "media",
          speakerNotes: "Добавьте точки зума в настройках, чтобы приближать детали картинки по клику.",
          data: {
            headline: "Новый интерфейс продукта",
            caption: "Короткая подпись к скриншоту или фото",
            tag: "Визуал",
            imageFit: "contain",
            focusPoints: []
          }
        }
      };
    case "kpi":
      return {
        slide: {
          id,
          productId,
          layout: "kpi",
          speakerNotes: "Ключевые показатели роста за год.",
          data: {
            headline: "Главные цифры года",
            metrics: [
              { value: "+120%", label: "Рост пользователей", delta: "к прошлому году" },
              { value: "99.9%", label: "Стабильность", delta: "SLA 2026" },
              { value: "24", label: "Крупных релиза", delta: "2 в месяц" },
              { value: "×2.5", label: "Скорость работы", delta: "после апдейта" }
            ],
            summaryText: "Краткий вывод по итогам года."
          }
        }
      };
    case "showcase":
      return {
        slide: {
          id,
          productId,
          layout: "showcase",
          speakerNotes: "Разбор главных обновлений.",
          data: {
            headline: "Что нового в продукте",
            features: ["Первое ключевое обновление", "Второе улучшение для клиентов", "Третий важный результат"],
            impact: "Главный измеримый эффект для бизнеса",
            imageFit: "contain",
            progressiveSteps: true
          }
        }
      };
    case "hero":
      return {
        slide: {
          id,
          productId,
          layout: "hero",
          speakerNotes: "Ключевая идея слайда.",
          data: {
            badge: "Фокус 2026",
            headline: "Главный результат года",
            lead: "Короткое описание сути обновления в 1–2 предложениях.",
            highlights: ["Первый важный тезис", "Второй важный тезис", "Третий важный тезис"],
            progressiveSteps: true
          }
        }
      };
    case "comparison":
      return {
        slide: {
          id,
          productId,
          layout: "comparison",
          speakerNotes: "Переключайте режим «Было ↔ Стало» прямо на одной сетке.",
          data: {
            headline: "Было → Стало",
            beforeTitle: "2025",
            afterTitle: "2026",
            displayMode: "toggle",
            rows: [
              { metric: "Время отклика", before: "320 мс", after: "45 мс", delta: "×7 быстрее" },
              { metric: "Конверсия", before: "12%", after: "24%", delta: "+12 п.п." },
              { metric: "Ручные операции", before: "6 ч / день", after: "15 мин", delta: "-95%" }
            ]
          }
        }
      };
    case "timeline":
      return {
        slide: {
          id,
          productId,
          layout: "timeline",
          speakerNotes: "Основные этапы по кварталам.",
          data: {
            headline: "Хронология года",
            progressiveSteps: true,
            items: [
              { quarter: "Q1", title: "Старт", detail: "Запуск базовой архитектуры", done: true },
              { quarter: "Q2", title: "Пилот", detail: "Первые 100 команд на борту", done: true },
              { quarter: "Q3", title: "Масштаб", detail: "Полный перевод трафика", done: true },
              { quarter: "Q4", title: "Релиз v2", detail: "Финальная полировка и рост", done: true }
            ]
          }
        }
      };
    case "sandbox":
      return {
        slide: {
          id,
          productId,
          layout: "sandbox",
          speakerNotes: "Свободный холст: видео без звука, iframe или авторский HTML-блок.",
          data: {
            headline: "Интерактивный холст",
            mode: "html",
            htmlCode:
              '<div style="height:100%;display:flex;align-items:center;justify-content:center;font-family:sans-serif;color:#f8fafc;text-align:center;"><div><div style="font-size:48px;font-weight:800;color:#fde68a;">Свободный HTML-блок</div><p style="font-size:20px;opacity:0.8;margin-top:12px;">Вставьте сюда любую HTML-вёрстку, видео или Figma-прототип</p></div></div>',
            caption: "Внутри единого каркаса презентации"
          }
        }
      };
    case "interactive": {
      if (kind === "quiz-results") {
        return {
          slide: {
            id,
            productId,
            layout: "interactive",
            speakerNotes: "Подведите итоги квиза и покажите таблицу лидеров.",
            data: {
              interactiveType: "quiz-results",
              interactiveId: "default",
              headline: "Итоги квиза",
              subtitle: "Таблица лидеров и баллы"
            }
          }
        };
      }
      if (kind === "quiz") {
        const quizId = `quiz-${productId ?? "deck"}-${uid}`;
        return {
          slide: {
            id,
            productId,
            layout: "interactive",
            speakerNotes: "Запустите раунд викторины со зрителями!",
            data: {
              interactiveType: "quiz",
              interactiveId: quizId,
              headline: "Вопрос квиза",
              subtitle: "Отвечайте с телефона"
            }
          },
          newQuiz: {
            id: quizId,
            productId,
            question: "Какой главный рекорд установил продукт в 2026?",
            options: ["Вариант A", "Вариант B (верный)", "Вариант C", "Вариант D"],
            correctIndex: 1,
            durationSec: 25,
            quizGroupId: "default",
            quizGroupTitle: "Квиз"
          }
        };
      }
      const pollId = `poll-${productId ?? "deck"}-${uid}`;
      return {
        slide: {
          id,
          productId,
          layout: "interactive",
          speakerNotes: "Попросите зрителей проголосовать по QR-коду.",
          data: {
            interactiveType: "poll",
            interactiveId: pollId,
            headline: "Живой опрос",
            subtitle: "Голосуйте с телефона"
          }
        },
        newPoll: {
          id: pollId,
          productId,
          question: "Что вам понравилось больше всего?",
          options: ["Скорость работы", "Новый дизайн", "Автоматизация", "Интеграции"]
        }
      };
    }
    case "summary":
      return {
        slide: {
          id,
          productId,
          layout: "summary",
          speakerNotes: "Планы на следующий год.",
          data: {
            badge: "Планы и выводы",
            headline: "Планы на 2027",
            subtitle: "Ключевые приоритеты команды",
            goals: [
              { quarter: "Q1 2027", title: "Этап 1", detail: "Описание первого фокуса" },
              { quarter: "Q2 2027", title: "Этап 2", detail: "Описание второго фокуса" },
              { quarter: "Q3 2027", title: "Этап 3", detail: "Описание третьего фокуса" },
              { quarter: "Q4 2027", title: "Этап 4", detail: "Описание четвёртого фокуса" }
            ],
            closingNote: "Спасибо за внимание!"
          }
        }
      };
    case "quote":
      return {
        slide: {
          id,
          productId,
          layout: "quote",
          speakerNotes: "Зачитайте цитату с паузой после ключевой мысли.",
          data: {
            eyebrow: "Голос клиента",
            quote: "Внедрение новой платформы сократило согласования с 4 дней до 15 минут — команды перестали ждать отчёты вручную.",
            author: "Алексей Смирнов",
            role: "Руководитель направления",
            company: "Партнёр года",
            imageFit: "contain"
          }
        }
      };
    case "gallery":
      return {
        slide: {
          id,
          productId,
          layout: "gallery",
          speakerNotes: "Покажите визуальное сравнение или серию экранов.",
          data: {
            headline: "Ключевые экраны релиза",
            subtitle: "2–3 визуала без обрезки важных деталей",
            spotlightSteps: false,
            items: [
              { url: "", tag: "Экран 01", caption: "Обновлённый рабочий стол", fit: "contain" },
              { url: "", tag: "Экран 02", caption: "Быстрый отчёт в один клик", fit: "contain" }
            ]
          }
        }
      };
    case "funnel":
      return {
        slide: {
          id,
          productId,
          layout: "funnel",
          speakerNotes: "Разберите каждый этап воронки по клику.",
          data: {
            headline: "Воронка внедрения",
            subtitle: "От первого запуска до ежедневной работы команд",
            progressiveSteps: true,
            stages: [
              { label: "Приглашены в пилот", value: "1 200", percent: 100, conversion: "100%", note: "Старт программы" },
              { label: "Активировали профиль", value: "980", percent: 82, conversion: "82%", note: "Прошли онбординг" },
              { label: "Регулярно используют", value: "740", percent: 62, conversion: "75% от акт.", note: "DAU > 4 раз/нед" },
              { label: "Рекомендуют коллегам", value: "510", percent: 43, conversion: "NPS 74", note: "Органический рост" }
            ]
          }
        }
      };
    case "chart":
      return {
        slide: {
          id,
          productId,
          layout: "chart",
          speakerNotes: "Обратите внимание на переломный рост во втором полугодии.",
          data: {
            headline: "Динамика по кварталам",
            subtitle: "Сравнение ключевого показателя за год",
            chartType: "bar",
            unit: "тыс.",
            primaryLabel: "2026",
            secondaryLabel: "План",
            points: [
              { label: "Q1", value: 42, secondaryValue: 38, tag: "Запуск" },
              { label: "Q2", value: 64, secondaryValue: 55 },
              { label: "Q3", value: 91, secondaryValue: 75 },
              { label: "Q4", value: 128, secondaryValue: 100, tag: "Рекорд" }
            ],
            callout: "+205% за год при перевыполнении плана в каждом квартале"
          }
        }
      };
    case "columns":
      return {
        slide: {
          id,
          productId,
          layout: "columns",
          speakerNotes: "Пройдитесь по каждому из 3 направлений.",
          data: {
            headline: "Три опоры продукта",
            subtitle: "Как устроена новая архитектура ценности",
            spotlightSteps: false,
            columns: [
              {
                badge: "01",
                title: "Скорость",
                metric: "< 120 мс",
                points: ["Мгновенный отклик интерфейса", "Кэширование на уровне сессии", "Нулевые задержки в пике"],
                accentTag: "Инфраструктура"
              },
              {
                badge: "02",
                title: "Простота",
                metric: "2 клика",
                points: ["Единый сценарий без лишних форм", "Автозаполнение полей", "Понятные подсказки"],
                accentTag: "UX"
              },
              {
                badge: "03",
                title: "Надёжность",
                metric: "99.98%",
                points: ["Резервирование узлов", "Автоматический откат сбоев", "Мониторинг 24/7"],
                accentTag: "SLA"
              }
            ]
          }
        }
      };
    case "canvas":
      return {
        slide: {
          id,
          productId,
          layout: "canvas",
          speakerNotes: "Свободно редактируемый холст: перетаскивайте и меняйте элементы прямо на слайде.",
          data: {
            headline: "Редактируемый холст",
            elements: [
              {
                id: `el-${uid}-1`,
                type: "text",
                x: 80,
                y: 80,
                w: 840,
                h: 90,
                zIndex: 1,
                content: "Заголовок свободного слайда",
                style: { fontSize: 44, fontWeight: "black", align: "left", color: "#F8FAFC" }
              },
              {
                id: `el-${uid}-2`,
                type: "text",
                x: 80,
                y: 190,
                w: 860,
                h: 180,
                zIndex: 2,
                content: "Кликните по любому блоку, чтобы перетащить его, изменить размер или отредактировать текст.",
                style: { fontSize: 24, fontWeight: "normal", align: "left", color: "#CBD5E1" }
              }
            ]
          }
        }
      };
  }
}
