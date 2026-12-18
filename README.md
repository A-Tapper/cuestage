# CueStage

**CueStage** — платформа для создания живых онлайн-презентаций, совместной подготовки слайдов командой и режиссируемого показа в Zoom/эфире с интерактивом для зрителей.

> CueStage — collaborative live presentation studio, stage director console & real-time audience interaction platform (foundation for multi-team SaaS workspaces).

## Локальное демо для команды

Для запуска нужны Node.js 22 или новее и npm. В корне репозитория выполните `npm ci`, `npm run build:team` и `npm run start:team`. При первом запуске откройте файл `data/team-demo/Open CueStage.html` на том же устройстве. Одноразовая ссылка создаёт первого администратора. Не пересылайте файл.

[Сценарий демо и тесты](docs/product/LOCAL-DEMO.md) · [Карта пути продакта и администратора](docs/product/CueStage-journeys.md) · [План работ](docs/product/CueStage-plan.md) · [Навык для личного агента](skills/cuestage/SKILL.md)

Командное демо работает на порту 3010 в отдельной базе. У него своя авторизация по приглашениям. Инструкция по запуску исходной Studio приведена ниже.

---

## Ключевые возможности

- **Совместная Студия (`/studio`)**:
  - вход по логину (без пароля на данном этапе), личная библиотека презентаций, дублирование, экспорт/импорт JSON, выдача доступа другим пользователям по логину или публичный режим;
  - редактирование одной презентации несколькими участниками одновременно с индикацией присутствия (`Socket.IO` комнаты `studio:<deckId>`, гранулярные патчи и атомарные операции структуры);
  - вложенная структура *Продукт / Раздел → Слайды*, настройка тем и фонов разделов.
- **18 адаптивных шаблонов слайдов и 12 тем настроения**:
  - `anchor`, `hero`, `bento`, `kpi`, `media`, `showcase`, `timeline`, `comparison`, `quote`, `gallery`, `funnel`, `chart`, `columns`, `summary`, `chapter`, `sandbox` (видео/HTML/embed), `interactive` (опрос/квиз), `canvas` (свободный холст);
  - 12 тем (`MOOD_THEMES`), пользовательские hex-акценты (`accentOverride`), 4 режима фона (`BgStyle`), защита от переполнения контента.
- **ИИ-помощник и выбор модели по API-ключу**:
  - поддержка **LLM-роутера** (OpenAI-совместимого), **OpenAI**, **Google Gemini** и любого **Custom OpenAI-compatible API**;
  - ключ вводится в браузере (хранится только в `sessionStorage` текущей вкладки), список доступных моделей загружается явно по кнопке **«Получить модели»** (без автозапросов и без повторов при 401/403);
  - улучшение активного слайда и текста суфлёра или генерация 1–6 нативных слайдов из текста/брифа.
- **Импорт `.pptx` и `.pdf` в 3 режимах**:
  - **В наш стиль** — разбор текстов, графиков, таблиц, картинок и заметок суфлёра (опционально с доработкой через ИИ);
  - **Редактируемый холст** — перенос блоков PowerPoint по координатам;
  - **Точный 1-в-1 + суфлёр** — рендер слайдов через `LibreOffice` + `pdftoppm` (`poppler-utils`) с сохранением заметок спикера.
- **Эфирный экран (`/stage`), Пульт режиссёра (`/director`) и Зал (`/join`)**:
  - театральные шторки (4 световых эффекта), пошаговое раскрытие контента, горячие клавиши (`F` — полный экран, `Z` — зона камеры Zoom, `T` — таймер);
  - единый пульт режиссёра с телесуфлёром, превью эфира, опросами, квизами с рейтингом, модерацией Q&A и экспортом CSV/JSON;
  - мобильный экран зрителя (`/join`) с вводом имени, вопросами, голосованием и живыми реакциями (оптимизировано под 200+ зрителей и 15+ спикеров одновременно).

---

## Быстрый старт

Требования: **Node.js >= 22** (используется встроенный `node:sqlite`), для режима импорта «Точный 1-в-1» — `LibreOffice` и `poppler-utils` (`pdftoppm`).

```bash
npm install
cp .env.example .env
npm run build
npm run dev
```

После запуска откройте:
- `http://localhost:5173/` — центр управления CueStage
- `http://localhost:5173/studio` — конструктор и библиотека презентаций
- `http://localhost:5173/stage` — экран трансляции
- `http://localhost:5173/director` — пульт режиссёра (PIN по умолчанию задаётся в `DIRECTOR_PIN`)
- `http://localhost:5173/join` — экран зрителей

### Продакшн-режим (единый сервер)

```bash
npm run build
npm start
```

Fastify + Socket.IO сервер запустится на `http://127.0.0.1:3001` и автоматически раздаст статический фронтенд из `apps/web/dist`.

---

## Переменные окружения (`.env`)

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `PORT` | Порт HTTP/WebSocket-сервера | `3001` |
| `HOST` | Хост прослушивания | `0.0.0.0` |
| `DIRECTOR_PIN` | PIN-код для доступа к `/director` | `2026` |
| `PUBLIC_URL` | Публичный URL сервиса (для QR-кода и ссылок) | `http://localhost:3001` |
| `DB_PATH` | Путь к SQLite-базе (`WAL`) | `data/presentation.sqlite` |
| `UPLOADS_DIR` | Директория для загружаемых медиа и импортов | `data/uploads` |
| `DEFAULT_LLM_ROUTER_URL` | Опциональный URL OpenAI-совместимого роутера по умолчанию для подсказки в Студии | пусто |

---

## Скрипты проверки и деплоя

```bash
# Проверка типов во всех workspace-пакетах
npm run typecheck

# Локальный интеграционный тест ИИ-роутера (с mock HTTP-сервером, без внешних вызовов)
node scripts/verify-ai-router.mjs

# Тест совместной работы и импорта PPTX
node scripts/verify-collab-pptx.mjs

# Локально после npm run build:team, с отдельным процессом сервера и временной БД
# 200 зрителей, 15 пультов, 1 проектор, 102 слайда с пятью PNG
node scripts/stress-test.mjs --team --heavy --timeout=90000

# Тест CueStage MCP-сервера
node scripts/verify-mcp.mjs
```

Для автоматического деплоя на Ubuntu/Debian VPS через SSH (`plink`/`pscp`) предусмотрен [scripts/deploy.ps1](scripts/deploy.ps1), использующий переменные `DEPLOY_*` из локального `.env`. По умолчанию скрипт устанавливает командный режим. Для классического задайте `CUESTAGE_TEAM=0`. Укажите собственный `DIRECTOR_PIN` и независимо сверенный `DEPLOY_HOSTKEY`. Нужна версия PuTTY с [поддержкой `-pwfile`](https://the.earth.li/~sgtatham/putty/latest/htmldoc/Chapter3.html#using-cmdline-pw). Для локального командного режима см. [инструкцию](docs/product/LOCAL-DEMO.md).

---

## Структура репозитория

```text
cuestage/
├── packages/shared/       # Общие TypeScript-типы, темы, архетипы слайдов, AI Design Guide, Socket.IO-протокол
├── apps/server/           # Fastify + Socket.IO + node:sqlite + PPTX/PDF импорт + AI-клиент
├── apps/web/              # React + Vite + Tailwind CSS UI (Studio, Stage, Director, Join)
├── apps/mcp/              # CueStage MCP-сервер (stdio) для подключения внешних ИИ-моделей и агентов
├── scripts/               # Скрипты проверки, стресс-теста и деплоя
└── .github/workflows/     # GitHub Actions CI
```

## Подключение через MCP

Внешние ИИ-агенты (Cursor, Claude Desktop, Codex CLI, Antigravity) могут подключаться к проектам CueStage через MCP-сервер [`apps/mcp`](apps/mcp/README.md) (`cuestage://design-guide`, инструменты чтения/создания/редактирования слайдов, настройки доступа и вывода в эфир).

## Лицензия

[MIT](LICENSE)
