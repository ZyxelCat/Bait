# app/proxy.mjs — ollama-tools-proxy

Прокси для opencode: принимает OpenAI-совместимые запросы `/v1/chat/completions` и, если в запросе есть `tools`, переводит их в нативный Ollama API (`/api/chat`), где локальная модель реально вызывает инструменты. Нужен, потому что Ollama не поддерживает tools через `/v1`.

## Запуск

```
node app/proxy.mjs   # 127.0.0.1:11436
```

## Порты и адреса

| Что | Значение | Откуда |
| --- | --- | --- |
| Слушает | `http://127.0.0.1:11436` (только localhost) | `OLLAMA_PROXY_PORT` (по умолчанию 11436) |
| Апстрим (Ollama/llama.cpp) | `http://127.0.0.1:11435` | `OLLAMA_BASE` |
| Движок | `ollama` (нативный `/api/chat`) или `llamacpp` (`/v1/chat/completions`) | `BAIT_ENGINE` |
| Лог | `$TMPDIR/opencode/ollama-proxy.log` | `tmpdir()` |

## Маршруты (входящие)

- `GET /models` → проксирует `GET ${OLLAMA}/v1/models`, возвращает статус/тело как есть.
- `POST /v1/chat/completions` — единственная рабочая точка:
  - есть `body.tools` → `nativeChat()` (tools-режим);
  - нет tools → `plainChat()` (короткий ответ без инструментов).
- Любой другой путь/метод → `404 {"error":{"message":"not found"}}`.
- Тело не JSON → `400 bad json`.
- Ошибка апстрима в tools-режиме → `502` с текстом ошибки.

## Таймауты / попытки

- **До 3 попыток** в `nativeChat` и `plainChat`, если задача про файл, а вызова нет / ответа нет.
- `temperature`: tools — `Math.min(0.6, t + (attempt-1)*0.1)`, иначе `0.2 + (attempt-1)*0.1`; plain — фикс. `0.3`.
- `num_predict`/`max_tokens`: tools — 1600, plain — 1024, перевод новостей — 2000.
- `stream: false` во всех внутренних запросах к апстриму; наружу — SSE (`text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`), завершение `data: [DONE]`.
- Апстрим-ошибка в `llamaChat` бросает исключение → `502`; в `translateItems` при llamacpp — молча `null`.

## Что делает (коротко)

1. **Компактный system** (~9k токенов от opencode заменяется коротким «Ты — Байт…»), чтобы слабая 1.7b вызывала инструменты.
2. **Адаптер сообщений** `toOllamaMessages`: system выбрасывается, `tool` → `role:"tool"`, `tool_calls` → `arguments` объектом (строка даёт 400), JSON-вызов в тексте → `tool_call`.
3. **Выбор режима**: `needsTools()` по regex `TOOL_HINTS` (создай/сделай/word/документ/курс/новости/найди в памяти/голосом…); если нет — простой ответ без инструментов.
4. **llama.cpp путь** (`BAIT_ENGINE=llamacpp`): не пересобирает сообщения в формат Ollama — llama-server сам делает tool-calling (`--jinja`); `openAIMessages` приводит tool_calls к OpenAI-виду.
5. **Пост-обработка ответа**: дедупликация повторных tool_calls; `parseTextCall` (голое имя инструмента / JSON в тексте → вызов); для новостей — `restoreNewsLinks`, `wrapBareNewsLinks`, `stripForeign`, `russianizeNews` (перевод пунктов на русский с сохранением ссылок).
6. **Без tools**: `plainChat` — короткий system (голосовой агент <2000 символов сохраняется), до 3 попыток, SSE-ответ.

## Ограничения

- Только localhost (`127.0.0.1`), без TLS, без аутентификации — это локальный прокси для opencode.
- Не менять версию/установщик/update.json — зона Байта.
- Файл — единственная исходная точка входа в `app/`; остальное в `app/` — бандл.
