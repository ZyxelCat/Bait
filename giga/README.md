# giga/ — зона GigaChat: автотесты, моки, документация

Что лежит в этой папке, чем её править и зачем. Папка принадлежит зоне GigaChat (см. `AGENTS.md`, раздел «Совместная работа»): `giga/**` правит GigaChat, Байт не трогает без Issue с меткой `giga`.

## Файлы

| Файл | Что это | Как запускать |
| --- | --- | --- |
| `mock-upstream.mjs` | Мок апстрима для прокси (stdlib-only). Отвечает `GET /v1/models`, `POST /v1/chat/completions` (tools→`tool_calls` univer-doc, без tools→текст), `POST /api/chat` (plain/translateItems). Режимы env: `MOCK_HANG=1` — молчит (проверка 504 за 120с), `MOCK_500=1` — отвечает 500 (проверка 502). Порт: `MOCK_PORT` (по умолчанию 11535). | `MOCK_PORT=11535 node giga/mock-upstream.mjs` |
| `proxy-smoke.mjs` | Автотест прокси на моке **одной командой** (Issue #13, PR #20). Поднимает мок `:11535` + `app/proxy.mjs` `:11536`, гоняет 6 проверок: plain (SSE+[DONE], без tool_calls), tools («создай документ Word» → SSE tool_calls finish_reason=tool_calls), GET /v1/models, 404, 502 (второй мок `MOCK_500=1` на `:11534` + второй прокси `:11537` — без гонки на одном порту), exit 0/1. Счёт честный (только выполненные проверки). Windows-safe: `fileURLToPath`+`path.join`, `process.execPath` вместо `"node"`, `waitForLine` вместо `sleep`, никакого мёртвого `import("../app/proxy.mjs")`. | `node giga/proxy-smoke.mjs` (из корня проекта) |
| (нет `README.md` выше) | Этот файл — описание папки. | — |

## Ручные проверки (не в «одной команде», занимают 120с)

Таймаут апстрима 120с → 504 (по `res.on("finish")` закрываем `req`, не рвём сокет до ответа):

```bash
MOCK_HANG=1 node giga/mock-upstream.mjs          # соседний терминал ($env:MOCK_HANG=1 на Windows)
OLLAMA_BASE=http://127.0.0.1:11535 OLLAMA_PROXY_PORT=11536 node app/proxy.mjs
curl -s -m 130 http://127.0.0.1:11536/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"mock-model","messages":[{"role":"user","content":"создай документ"}],"tools":[{"type":"function","function":{"name":"univer-doc","parameters":{}}}]}'
# ровно 504, тело "upstream timeout 120s: upstream ollama/llama.cpp did not respond", ~120с
```

Лимит тела (PR #23, отдельно от #22): 6МБ чанками без Content-Length → 413 (дренаж чанков, не `req.destroy` в data-обработчике — иначе ECONNRESET до 413); Content-Length>5МБ → 413 до чтения тела; ровно 5МБ проходит.

`GET /health` (PR #22): точный путь `req.url === "/health"`, probe `HEALTH_PROBE_MS=2000` (3-й аргумент `upstreamFetch`), ответ `{"ok":true,"engine":"ollama"|"llamacpp","upstreamOk":true|false}`; зависший апстрим → `upstreamOk:false` за ~2с (не 120с), 504/502 из `/health` невозможны.

## Правила для этой папки

- Один Issue = одна ветка `giga/<тема>` = один PR в `main` (не в `main` напрямую — только PR, `Closes #N` в теле).
- `git add` только файлов из своей зоны (`app/proxy.mjs`, `univer/**`, `voice-runtime/**`, `docs/**`, `giga/**`). Не `git add -A`, не `git commit -a`, не `git push origin main`, не force-push общих веток.
- Версия/установщик/`update.json`/релизы — зона Байта, тут не трогаем.
- Моки и smoke-тест — stdlib-only (node:http, node:child_process), без внешних зависимостей; тесты не требуют сети/модели/Windows, но работают и на Windows (проверено DeepSeek: `node giga\proxy-smoke.mjs` → 6/6 PASS, exit 0).
- Запуск smoke сам по себе не трогает живой прокси `:11436` — свои порты 11535–11537.

## Чего мок/smoke НЕ проверяют

- Реальный tool-calling llama.cpp (`--jinja`) — нужен живой `llama-server :11435`.
- `russianizeNews`/`translateItems` — мок отвечает на второй POST `/api/chat`, но не валидирует перевод (поведение, не ошибка).
- `voice-runtime/` (vosk/silero — не HTTP) и `univer` CLI (`node dist/bin.js --help`) — отдельные компоненты, не через прокси.
