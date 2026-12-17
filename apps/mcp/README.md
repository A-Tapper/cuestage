# CueStage MCP Server (`@cuestage/mcp`)

Model Context Protocol (MCP) сервер для подключения внешних ИИ-агентов (Cursor, Claude Desktop, Codex CLI, OpenCode, Antigravity) к живым проектам **CueStage**.

Агенты могут читать руководство по дизайну CueStage, просматривать существующие презентации, пересобирать слайды под единый стиль с суфлёром, добавлять разделы, управлять доступом и выводить презентацию в эфир — все изменения сразу синхронизируются с открытой Студией по WebSocket.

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
