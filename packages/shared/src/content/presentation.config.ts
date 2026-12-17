import type { PresentationConfig, Speaker } from "../types/deck.js";
import type { PollConfig, QuizConfig } from "../types/interactive.js";
import { finCoreModule } from "./products/01-fincore.js";
import { dataStreamModule } from "./products/02-datastream.js";
import { cloudPulseModule } from "./products/03-cloudpulse.js";
import { authShieldModule } from "./products/04-authshield.js";
import { ecoPayModule } from "./products/05-ecopay.js";
import { logiTrackModule } from "./products/06-logitrack.js";
import { novaCrmModule } from "./products/07-novacrm.js";
import { devPortalModule } from "./products/08-devportal.js";
import { pulseAiModule } from "./products/09-pulseai.js";
import { mobileHubModule } from "./products/10-mobilehub.js";

const productModules = [
  finCoreModule,
  dataStreamModule,
  cloudPulseModule,
  authShieldModule,
  ecoPayModule,
  logiTrackModule,
  novaCrmModule,
  devPortalModule,
  pulseAiModule,
  mobileHubModule
];

export const SPEAKERS: Speaker[] = [
  { id: "spk-01", name: "Дмитрий Волков", role: "Product Lead · FinCore", initials: "ДВ", token: "volkov-01", productIds: ["prod-01"] },
  { id: "spk-02", name: "Ольга Нестерова", role: "Data Platform Lead · DataStream", initials: "ОН", token: "nesterova-02", productIds: ["prod-02"] },
  { id: "spk-03", name: "Алексей Смирнов", role: "Руководитель продукта · CloudPulse", initials: "АС", token: "smirnov-03", productIds: ["prod-03"] },
  { id: "spk-04", name: "Максим Лебедев", role: "Security Lead · AuthShield", initials: "МЛ", token: "lebedev-04", productIds: ["prod-04"] },
  { id: "spk-05", name: "Елена Соколова", role: "Head of Product · EcoPay", initials: "ЕС", token: "sokolova-05", productIds: ["prod-05"] },
  { id: "spk-06", name: "Сергей Громов", role: "Logistics Lead · LogiTrack", initials: "СГ", token: "gromov-06", productIds: ["prod-06"] },
  { id: "spk-07", name: "Артём Орлов", role: "VP of Product · NovaCRM", initials: "АО", token: "orlov-07", productIds: ["prod-07"] },
  { id: "spk-08", name: "Илья Сорокин", role: "Platform Lead · DevPortal", initials: "ИС", token: "sorokin-08", productIds: ["prod-08"] },
  { id: "spk-09", name: "Анна Морозова", role: "AI Product Lead · PulseAI", initials: "АМ", token: "morozova-09", productIds: ["prod-09"] },
  { id: "spk-10", name: "Никита Крылов", role: "Mobile Head · MobileHub", initials: "НК", token: "krylov-10", productIds: ["prod-10"] },
  { id: "spk-11", name: "Виктория Белова", role: "Tech Lead · FinCore", initials: "ВБ", token: "belova-11", productIds: ["prod-01"] },
  { id: "spk-12", name: "Павел Зайцев", role: "ML Architect · PulseAI", initials: "ПЗ", token: "zaytsev-12", productIds: ["prod-09"] }
];

export const POLLS: Record<string, PollConfig> = {
  "poll-opening": {
    id: "poll-opening",
    productId: null,
    question: "С каким настроением вы встречаете итоги 2026 года?",
    options: [
      "Гордимся результатами — год был мощным",
      "Ждём цифр и инсайтов от соседних команд",
      "Готовы заряжаться идеями на 2027 год",
      "Пришли за главным призом в финальном квизе"
    ]
  },
  "poll-cloudpulse": {
    id: "poll-cloudpulse",
    productId: "prod-03",
    question: "Что стало главным прорывом CloudPulse в 2026 году?",
    options: [
      "Умная корреляция алертов без ложных срабатываний",
      "Карта зависимостей микросервисов без агентов",
      "Снижение времени восстановления (MTTR) до 6 минут",
      "Предсказание пиковых нагрузок за 40 минут"
    ]
  },
  "poll-ai-2027": {
    id: "poll-ai-2027",
    productId: "prod-09",
    question: "Какой AI-сценарий в PulseAI приоритетнее для вашей команды в 2027?",
    options: [
      "Авто-саммари созвонов и постановка задач",
      "Конструктор внутренних агентов без кода",
      "Умный поиск по документации и кодовой базе",
      "Аналитика клиентских обращений в реальном времени"
    ]
  }
};

export const QUIZZES: Record<string, QuizConfig> = {
  "quiz-midshow": {
    id: "quiz-midshow",
    productId: "prod-05",
    question: "До скольких секунд сократилось время чекаута в EcoPay после запуска оплаты в 1 клик?",
    options: ["До 4.5 секунд", "До 1.4 секунды", "До 2.9 секунды", "До 0.3 секунды"],
    correctIndex: 1,
    durationSec: 25
  },
  "quiz-finale": {
    id: "quiz-finale",
    productId: null,
    question: "Сколько продуктовых команд перешли на единую потоковую шину DataStream в 2026 году?",
    options: ["3 ключевые команды", "Половина продуктов (5)", "Все 10 продуктов экосистемы", "Пока в пилотном режиме"],
    correctIndex: 2,
    durationSec: 25
  }
};

export const PRESENTATION_CONFIG: PresentationConfig = {
  title: "Итоги года · 2026",
  year: 2026,
  subtitle: "10 продуктов · Единая экосистема",
  curtain: {
    badge: "ANNUAL SHOWCASE · 2026",
    title: "Итоги года 2026",
    subtitle: "10 продуктов · Главные результаты и планы",
    effect: "spotlights"
  },
  directorPin: "2026",
  stageKey: "stage-2026",
  speakers: SPEAKERS,
  products: productModules.map((m) => m.product),
  polls: POLLS,
  quizzes: QUIZZES,
  slides: [
    {
      id: "slide-00-cover",
      productId: null,
      layout: "anchor",
      durationSec: 60,
      speakerNotes: "Добро пожаловать на итоговую годовую презентацию 2026! Сегодня 10 продуктовых блоков, живые опросы и квиз. Пока коллеги подключаются, переходите к приветственному опросу.",
      data: {
        eyebrow: "ANNUAL SHOWCASE · 2026",
        bigValue: "10 в 1",
        headline: "Единая продуктовая экосистема",
        subtext: "Главные цифры, демонстрации и планы развития на 2027 год"
      }
    },
    {
      id: "slide-00-warmup-poll",
      productId: null,
      layout: "interactive",
      durationSec: 60,
      speakerNotes: "Разогреваем аудиторию! Режиссёр открывает приветственный опрос — дайте зрителям 30–40 секунд проголосовать и проверьте работу живых реакций.",
      data: {
        interactiveType: "poll",
        interactiveId: "poll-opening",
        headline: "Разогрев перед стартом",
        subtitle: "Сканируйте QR-код справа или переходите по ссылке из чата Zoom"
      }
    },
    ...productModules.flatMap((m) => m.slides),
    {
      id: "slide-99-finale-quiz",
      productId: null,
      layout: "interactive",
      durationSec: 90,
      speakerNotes: "Финальный вопрос викторины! После раскрытия ответа поздравим лидеров рейтинга в правом блоке экрана.",
      data: {
        interactiveType: "quiz",
        interactiveId: "quiz-finale",
        headline: "Финальный раунд · Битва за топ рейтинга",
        subtitle: "Последний шанс набрать баллы и подняться на пьедестал!"
      }
    },
    {
      id: "slide-99-finale",
      productId: null,
      layout: "summary",
      durationSec: 120,
      speakerNotes: "Спасибо всем спикерам и зрителям за отличный год! Напоминаем, что оставшиеся вопросы из Q&A мы выгрузим и разберём в командном канале.",
      data: {
        isFinale: true,
        headline: "Спасибо за 2026 год!",
        subtitle: "Общие цели нашей продуктовой экосистемы на 2027",
        goals: [
          { quarter: "Q1 2027", title: "Единый AI-слой во всех 10 продуктах", detail: "Бесшовный доступ к корпоративным агентам из любого интерфейса." },
          { quarter: "Q2 2027", title: "Глобальное масштабирование", detail: "Локализация ядра и выход в новые регионы присутствия." },
          { quarter: "Q3 2027", title: "Zero-Ops инфраструктура", detail: "Автоматическое самовосстановление сервисов без ручного дежурства." },
          { quarter: "Q4 2027", title: "×2 к ключевым метрикам", detail: "Рост выручки и удовлетворённости пользователей на всём портфеле." }
        ],
        closingNote: "Вопросы, не прозвучавшие в эфире, сохранены в Q&A — ответы опубликуем сегодня вечером."
      }
    }
  ]
};
