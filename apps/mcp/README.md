# CueStage MCP Server (`@cuestage/mcp`)

Model Context Protocol (MCP) сервер для подключения внешних ИИ-агентов (Cursor, Claude Desktop, Codex CLI, OpenCode, Antigravity) к живым проектам **CueStage**.

Агенты могут читать руководство по дизайну CueStage, просматривать существующие презентации, пересобирать слайды под единый стиль с суфлёром, добавлять разделы, управлять доступом и выводить презентацию в эфир — все изменения сразу синхронизируются с открытой Студией по WebSocket.

## Настройка для участника команды

После демо откройте «Начать с агентом». Для подготовки локального файла достаточно навыка. Если агенту нужны каталог команды и публикация, скачайте единый архив, распакуйте и создайте личный ключ в Studio. Автоматическая установка работает на macOS и Linux с Python 3.9+, Node.js 22+ и командой `codex` или `claude`. Выполните в папке комплекта команду для своего клиента, подставив адрес своей Studio.

```sh
python3 install.py --client codex --url http://127.0.0.1:3010
python3 install.py --client claude --url http://127.0.0.1:3010
```

Адрес 127.0.0.1 подходит только при локальном запуске. Удалённая Studio требует HTTPS. Проверьте адрес в терминале перед вводом ключа. Не вставляйте ключ в команду, чат или репозиторий.

Установщик вызывает каталог через MCP и ждёт ответа. Он устанавливает навык в пользовательскую папку клиента и добавляет подключение `cuestage` через CLI. Чужую установку с таким же именем или изменённый навык он не заменит. В настройках клиента остаются пути запуска. Адрес и ключ хранятся **без шифрования** в `~/.cuestage/<client>/profile.json` с правами 600, каталог имеет права 700. Если запись ключа на диск нежелательна, используйте ручное подключение через защищённое окружение ниже.

Перезапустите клиент. Попросите агента получить перечень стилей через `cuestage_get_style_packs`. Для проверки установленного подключения и замены ключа выполните в распакованной папке нужную команду. Для Claude Code замените `codex` на `claude`.

```sh
python3 install.py --client codex --check
python3 install.py --client codex --renew
```

Замена ключа в Studio отключает предыдущий ключ на всех устройствах. После замены обновите его в каждом используемом клиенте и перезапустите клиент. Чтобы отключить доступ, отзовите ключ в Studio. Удалить локальное подключение можно через настройки MCP клиента, после чего удалите каталог выбранного клиента внутри `~/.cuestage`.

Для разработчиков после `npm run build:team` доступна команда `npm run verify:agent` для обоих клиентов или `npm run verify:agent -- codex` для одного. Она настраивает CLI с временными профилями и тестовой базой, проверяет каталог, истечение и замену ключа. Запросов к модели нет.

## Предварительная сборка

Из корня репозитория:

```bash
npm install
npm run build
```

## Переменные окружения

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `CUESTAGE_URL` | Адрес запущенного сервера CueStage (локально или удалённо по HTTPS) | `http://localhost:3001` |
| `CUESTAGE_TOKEN` | Персональный ключ MCP из рабочей области CueStage после вводного демо | не задан |
| `CUESTAGE_LOGIN` | Логин для локального режима без командной авторизации | `mcp-agent` |
| `CUESTAGE_DIRECTOR_PIN` | Опциональный PIN режиссёра для доступа к закрытым/чужим проектам и активации эфира | не задан |

В командном режиме выпустите ключ на странице «Агент» и передайте его в переменной `CUESTAGE_TOKEN`. Используйте HTTPS для удалённого сервера. Новый ключ заменяет предыдущий.

## Подключение к клиентам

### Claude Desktop / Cursor / Windsurf (`mcpServers`)

```json
{
  "mcpServers": {
    "cuestage": {
      "command": "node",
      "args": ["/ABS/PATH/TO/cuestage/apps/mcp/dist/index.js"],
      "env": {
        "CUESTAGE_URL": "http://localhost:3001",
        "CUESTAGE_LOGIN": "your-login"
      }
    }
  }
}
```

### Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.cuestage]
command = "node"
args = ["/ABS/PATH/TO/cuestage/apps/mcp/dist/index.js"]

[mcp_servers.cuestage.env]
CUESTAGE_URL = "http://localhost:3001"
CUESTAGE_LOGIN = "your-login"
```

## Что предоставляет MCP

### Ресурсы (`resources`)
- `cuestage://design-guide` — полный гайд по стилю CueStage, правилам плотности и JSON-схемам 15 нативных шаблонов
- `cuestage://themes` — 12 тем настроения (`MOOD_THEMES`)
- `cuestage://archetypes` — 18 архетипов слайдов (`SLIDE_ARCHETYPES`)

### Промпты (`prompts`)
- `transform_presentation_to_cuestage` — пошаговый сценарий чтения и пересборки существующей презентации под стиль CueStage
- `create_cuestage_presentation` — сценарий создания новой презентации с нуля

### Инструменты (`tools`)
- `cuestage_health`
- `cuestage_get_design_guide`
- `cuestage_list_decks`
- `cuestage_get_deck`
- `cuestage_create_deck`
- `cuestage_add_product`
- `cuestage_add_slides`
- `cuestage_update_slide`
- `cuestage_delete_slide`
- `cuestage_update_deck_meta`
- `cuestage_share_deck`
- `cuestage_start_broadcast` — в командном режиме после подтверждения запуска пользователем

С персональным ключом доступны также `cuestage://design-packs`, `cuestage_get_style_packs`, `cuestage_sync_offline_kit` (скачивает локальный редактор с текущим каталогом в новый временный каталог и возвращает путь к архиву и SHA-256), `cuestage_get_deck_version` и `cuestage_publish_local_project`. Инструмент публикации принимает проект `cuestage-local-1`, `requestId` и `confirm: true`. Он создаёт приватный черновик. Чтобы перенести заметки спикера с согласия пользователя, передайте `includeNotes: true`. При повторе одной публикации используйте тот же `requestId`.

### Проверка перед показом

Инструмент `cuestage_check_project` принимает объект `project` формата `cuestage-local-1`. Выполняет ту же проверку структуры, графиков и вопросов, что и редактор, без HTTP-запросов. В результате есть поле `errors`, замечания `issues` с номерами слайдов и число опросов и квизов. Факты и визуальные переносы проверяются отдельно.
