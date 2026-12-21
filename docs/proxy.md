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

## needTools / TOOL_HINTS — что включает инструменты

`needsTools()` (строка 65) решает, передавать ли `tools` в модель: проверяет **последний user-сообщение** (`lastUserText`) по regex `TOOL_HINTS` (строка 54, флаг `i`). Совпало → tools-режим (`nativeChat`); не совпало → `plainChat` без инструментов.

### Что включает инструменты (regex TOOL_HINTS)

| Группа | Фразы (кириллица/латиница, регистронезависимо) |
| --- | --- |
| Создание/запись | `созда`, `сдела`, `сформир`, `состав`, `напиши`, `запиши`, `экспорт`, `сохрани` |
| Офисные форматы | `word`, `документ`, `excel`, `таблиц`, `xlsx`, `docx`, `csv` |
| Чтение/открытие | `прочи`, `прочти`, `открой` |
| Отчёты/файлы | `отчет`, `отчёт`, `файл` |
| Крипто/цены | `курс`, `цен` (а/ы/у), `стоимост`, `стоит`, `котиров`, `битко`, `bitcoin`, `btc`, `eth`, `ethereum`, `solana`, `bnb`, `ton`, `крипт`, `монет`, `коин` |
| Новости | `новост` |
| Память/напоминание | `помн`, `вспомн`, `раньше`, `ранее`, `напомн`, `как мы`, `припоми` |
| Голос/озвучка | `голосом`, `озвуч`, `вслух` |
| Поиск в памяти | `найди в памяти`, `поищи в памяти`, `что в памяти`, `где написано`, `где лежит`, `где хранится` |

Важно: это **подстроки**, не слова. `цен` ловит «цена», «цены», «цену»; `новост` — «новости», «новостей»; `помн` — «помню», «запомни». Ложные срабатывания возможны («стоимост» в «стоимость проезда» — да, инструменты включатся).

### toolLikely (строка 181) — отдельный, более узкий regex

Используется **внутри** tools-режима для решения «а точно ли нужен вызов» (влияет на `attempt<3` повторно просить вызов). Только: `созда|сдела|сформир|состав|напиши|запиши|экспорт|сохрани|word|документ|excel|таблиц|xlsx|docx|прочи|открой`. Без крипто/новостей/памяти/голоса — финансовые и «найди в памяти» запросы tools-режим включают, но `toolLikely=false` не заставляет модель вызывать инструмент на 2–3 попытке.

### Что можно ломать при правках (и что нельзя)

- **Не ломать**: префиксы `созда`/`сдела`/`сформир` — на них держится весь «сделай файл/документ/таблицу». Сломать regex → модель перестанет вызывать `univer-doc`/`univer-sheet` на «сделай документ Word».
- **Не ломать**: `цен`/`курс`/`битко`/`крипт` — включает `crypto-prices`/`crypto-news`. Без них «какой курс биткоина» уйдёт в `plainChat` (без инструментов) и вернёт «не знаю».
- **Не ломать**: `найди в памяти`/`что в памяти` — включает `bite-search`. Сломать → поиск по памяти перестаёт вызываться.
- **Можно менять** (без потери поведения): порядок альтернатив внутри `|` (regex не зависит от порядка), добавление новых подстрок **только в конец** (не в середину кириллической группы — там нет якорей, но лучше не рисковать регистром), замена `i`-флага не нужна (регистр уже игнорируется).
- **Осторожно**: `TOOL_HINTS` применяется только к **последнему** user-сообщению (`lastUserText`, не к истории). Правка `lastUserText` (например, искать по всей истории) меняет поведение сильнее, чем правка списка фраз.
- `toolLikely` — не публичный API, только эвристика для повторных попыток; его regex можно сужать (добавлять `\b`), не боясь выключить tools-режим целиком.
- Не менять: `COMPACT_SYSTEM` (9k→короткий), `think:false`, `stream:false` — это не TOOL_HINTS, но сломает вызов инструментов независимо от regex.

## Диагностика: GET /health

`GET /health` (точное совпадение пути, не `includes`) — отвечает сразу, в апстрим ходит коротким пробным запросом, не зависит от таймаута 120 с:

```bash
curl -s http://127.0.0.1:11436/health
# {"ok":true,"engine":"ollama"|"llamacpp","upstreamOk":true|false}
```

- `ok` — всегда `true` (эндпоинт жив, процесс не упал).
- `engine` — текущий движок (`ollama` | `llamacpp`).
- `upstreamOk` — результат пробы `GET ${OLLAMA}/v1/models` с таймаутом 2000 мс (`HEALTH_PROBE_MS`, 3-й аргумент `upstreamFetch`). Живой апстрим → `true` мгновенно; зависший/недоступный → `false` через ~2 с, **не** через 120 с и без 504.
- Ни при каких условиях `/health` не отдаёт 504/502 и не роняет процесс: ошибка пробы ловится, `upstreamOk=false`, 200.
- Ограничение размера тела (5 МБ, 413) живёт только в PR #23 (`giga/body-limit`): ранняя проверка `Content-Length` (413 до чтения тела) и отсечение чанков внутри `readBody` без `req.destroy()`. В этом PR (#22) кода лимита нет; мок этого не проверяет (мок сам шлёт маленькие тела).

## Как проверить прокси на моке

Мок — любой HTTP-сервер, отвечающий на `POST /v1/chat/completions` (и опционально `GET /v1/models`) вместо живого Ollama/llama.cpp. Нужен, чтобы гонять прокси без модели и без Windows: на Linux (Omarchy) `app/proxy.mjs` — чистый Node, работает.

### 1. Мок-апстрим (один файл, stdlib)

```js
// mock-upstream.mjs
import http from "node:http"

const HANDLER = {
  "/v1/models": { data: { data: [{ id: "mock-model" }] } },
  "/v1/chat/completions": {
    // tools-режим: модель «вызывает» инструмент; plain-режим: просто текст
    data: (body) => {
      const hasTools = Array.isArray(body?.tools) && body.tools.length > 0
      return {
        id: "chatcmpl-mock",
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "mock-model",
        choices: [{
          index: 0,
          message: hasTools
            ? { role: "assistant", content: "", tool_calls: [{ id: "call_mock", type: "function", function: { name: "univer-doc", arguments: "{}" } }] }
            : { role: "assistant", content: "мок-ответ без инструментов" },
          finish_reason: hasTools ? "tool_calls" : "stop",
        }],
      }
    },
  },
}

http.createServer((req, res) => {
  if (req.method === "GET" && req.url.includes("/models")) {
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify(HANDLER["/v1/models"].data))
    return
  }
  if (req.method === "POST" && req.url.includes("/chat/completions")) {
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      let body = {}
      try { body = JSON.parse(raw) } catch {}
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify(HANDLER["/v1/chat/completions"].data(body)))
    })
    return
  }
  res.writeHead(404)
  res.end()
}).listen(11435, "127.0.0.1", () => console.log("mock-upstream :11435"))
```

Запустить в соседнем терминале: `node mock-upstream.mjs`.

### 2. Запустить прокси на моке

```bash
OLLAMA_BASE=http://127.0.0.1:11435 BAIT_ENGINE=ollama node app/proxy.mjs
# или llamacpp-режим (тот же мок отвечает /v1/chat/completions):
OLLAMA_BASE=http://127.0.0.1:11435 BAIT_ENGINE=llamacpp node app/proxy.mjs
```

Прокси слушает `127.0.0.1:11436` (`OLLAMA_PROXY_PORT`).

### 3. Прогнать запросы (curl)

**Без tools (plain-режим)** — должен вернуть SSE с текстом мока:

```bash
curl -s http://127.0.0.1:11436/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"mock-model","messages":[{"role":"user","content":"какого цвета крокодил?"}]}'
```

Ожидание: `data: {"id":"chatcmpl-proxy",...,"choices":[{"delta":{"content":"мок-ответ без инструментов"},"finish_reason":"stop"}]}` … `data: [DONE]`.
`needsTools` на «какого цвета крокодил?» не срабатывает → `plainChat`.

**С tools (tools-режим)** — должен вернуть SSE с `tool_calls`:

```bash
curl -s http://127.0.0.1:11436/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"mock-model","messages":[{"role":"user","content":"сделай документ Word с текстом привет"}],"tools":[{"type":"function","function":{"name":"univer-doc","description":"doc","parameters":{"type":"object","properties":{}}}]}'
```

Ожидание: SSE-чанки `tool_calls` → `finish_reason:"tool_calls"`. `TOOL_HINTS` ловит `созда`/`документ`/`word` → `nativeChat`.

**GET /models** — проксирует мок:

```bash
curl -s http://127.0.0.1:11436/v1/models
```

Ожидание: `{"data":[{"id":"mock-model"}]}`.

### 4. Проверить таймаут 120 с → 504

Поднять мок, который **не отвечает** (hang), и убедиться, что прокси не висит вечно:

```js
// mock-hang.mjs — принимает соединение и молчит
import http from "node:http"
http.createServer((req, res) => { /* no response */ }).listen(11435, "127.0.0.1")
```

```bash
OLLAMA_BASE=http://127.0.0.1:11435 node app/proxy.mjs
curl -s -m 130 http://127.0.0.1:11436/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"mock-model","messages":[{"role":"user","content":"сделай документ"}],"tools":[{"type":"function","function":{"name":"univer-doc","parameters":{}}}]}'
```

Ожидание: ровно **504** (не 502, не зависание) с телом `{"error":{"message":"upstream timeout 120s: upstream ollama/llama.cpp did not respond"}}` — через ~120 с. `curl -m 130` не даёт клиенту висеть дольше.
Если вернуть 502/не-AbortError — таймаут не сработал (не тот catch/статус).

### 5. Проверить 502 (не-таймаут)

Мок, отвечающий `500`:

```js
res.writeHead(500); res.end("boom")
```

Ожидание: `502` с текстом `upstream 500: boom` (не 504 — не AbortError).

### 6. node --check (синтаксис, но не поведение)

```bash
node --check app/proxy.mjs   # exit 0
```

Важно: `node --check` ловит только синтаксис. Удалённую строку `const body = ...` в `llamaChat` он **не** ловит (ReferenceError всплывает только при реальном вызове). Поэтому «--check зелёный» ≠ «прокси работает» — всегда гонять п.3–5.

### Чего мок не проверяет

- Реальный tool-calling llama.cpp (`--jinja`) — нужен живой `llama-server` на 11435.
- `russianizeNews`/`translateItems` (вызывают апстрим повторно) — мок должен отвечать на второй POST `/api/chat` (plain-режим), иначе перевод молча вернёт `null` (поведение, не ошибка).
- `vosk-transcriber`/Silero — это `voice-runtime/`, не прокси.
- `univer` CLI — отдельная команда `node dist/bin.js --help`, не через прокси.

### 7. Автотест одной командой

Скрипт + мок — `giga/mock-upstream.mjs` и `giga/proxy-smoke.mjs` (зона GigaChat). Запуск из корня проекта:

```bash
node giga/proxy-smoke.mjs    # Linux/macOS
node.exe giga\proxy-smoke.mjs  # Windows (process.execPath внутри — не "node")
```

Что делает (одна команда, без сети/модели/Windows): поднимает мок на `127.0.0.1:11535`, прокси на `11536` (`OLLAMA_BASE=127.0.0.1:11535 BAIT_ENGINE=llamacpp`), гоняет 5 кейсов и печатает PASS/FAIL с exit 0/1:

1. **plain** (без tools) → 200 + SSE + `[DONE]`, без `tool_calls`;
2. **tools** («создай документ Word» — TOOL_HINTS ловит `созда`) → 200 + SSE `tool_calls` `finish_reason=tool_calls`;
3. **GET /v1/models** → 200 `{"data":[{"id":"mock-model"}]}`;
4. **404** `POST /v1/not-a-route` → 404;
5. **500-мок → 502** — второй мок на `:11534` с `MOCK_500=1` + второй прокси на `:11537` (не перезапуск мок на том же порту — гонка/занятость), assert ровно 502, не 504 и не 200.

Честный счёт: итог `${ran.length}/${ran.length} PASS` — только реально выполненные проверки (не «5/5» при 4 кейсах). Кейс 502 считается.

Windows-фиксы (по замечанию DeepSeek к PR #20, вернули с правкой):
- ROOT — `fileURLToPath` + `path.join` (не `new URL("../").pathname` → `/C:/...`); `spawn(process.execPath, ...)` вместо `"node"` (shims на Windows).
- Нет мёртвого `import("../app/proxy.mjs")` — он поднимал второй сервер на 11436 (конфликт с живым); вместо него spawn + `waitForLine`.
- Гонка `sleep(1200)` → `waitForLine(proc, "mock-upstream :11535" / "ollama-tools-proxy:", 6000)` с понятной ошибкой.
- `MOCK_HANG` — env, не аргумент: ручной 504-шаг ниже.

Таймаут 120 с → 504 вручную (не в одной команде, занимает 120 с):

```bash
MOCK_HANG=1 node giga/mock-upstream.mjs          # соседний терминал ($env:MOCK_HANG=1 на Windows)
OLLAMA_BASE=http://127.0.0.1:11535 OLLAMA_PROXY_PORT=11536 node app/proxy.mjs
curl -s -m 130 http://127.0.0.1:11536/v1/chat/completions -H 'Content-Type: application/json' -d '{"model":"mock-model","messages":[{"role":"user","content":"создай документ"}],"tools":[{"type":"function","function":{"name":"univer-doc","parameters":{}}}]}'
```

Ожидание: ровно 504, тело `upstream timeout 120s: upstream ollama/llama.cpp did not respond`, через ~120 с. Если 502/зависание — `upstreamFetch` не на всех путях или catch не различает AbortError.

Проверено (реальный прогон, Linux): `node --check` exit 0; `timeout 90 node giga/proxy-smoke.mjs` → 6/6 PASS (plain×2, tools, models, 404, 502), run_exit=0.

Чего мок не проверяет: реальный tool-calling llama.cpp (`--jinja`, нужен живой `llama-server:11435`), `russianizeNews`/`translateItems` (мок отвечает на второй POST `/api/chat`, но не валидирует перевод — поведение, не ошибка), `voice-runtime/`, `univer` CLI.

## Ограничения

- Только localhost (`127.0.0.1`), без TLS, без аутентификации — это локальный прокси для opencode.
- Не менять версию/установщик/update.json — зона Байта.
- Файл — единственная исходная точка входа в `app/`; остальное в `app/` — бандл.

## Сводка: маршруты, коды ошибок, переменные окружения

| Маршрут | Метод | Что делает | Провал |
|---|---|---|---|
| `/v1/models` | GET | список моделей проксирует `OLLAMA_BASE` | 502/504 при недоступном апстриме, 404 для других путей |
| `/health` | GET | `{ok, engine, upstreamOk, uptimeSec, port}` | probe 2 с, никогда не зависает (504/502 не шлёт — только 200 с `upstreamOk:false`) |
| `/v1/chat/completions` | POST | проксирует в Ollama (`/api/chat`) или llama.cpp (`/v1/chat/completions`) по `BAIT_ENGINE` | таймаут 120 с → 504 «upstream timeout …»; сетевая ошибка Ollama → 502; тело >5 МБ → 413 |
| любой другой путь | любой | — | `404 {"error":{"message":"not found"}}` (`/v1/modelsfoo`, `/v1/chat/completionsfoo`, `/healthz` — 404, query не влияет: путь режется по `?`) |

| Код | Когда | Тело |
|---|---|---|
| 404 | не-роут (путь ≠ точно `/v1/models`, `/health`, `/v1/chat/completions`) | `{"error":{"message":"not found"}}` |
| 413 | тело > 5 МБ (Content-Length заранее или при чтении, чанками 64 КБ без полной буферизации) | `request body too large (5 MB)` |
| 502 | Ollama: сетевая ошибка или 500-ответ апстрима | `upstream …` |
| 504 | AbortController 120 с на fetch к апстриму (llama.cpp и probe), НЕ 502 | `upstream timeout …` |

| Переменная | Значение по умолчанию | Что меняет |
|---|---|---|
| `OLLAMA_BASE` | `http://127.0.0.1:11435` | адрес апстрима Ollama (протокол+host+port) |
| `OLLAMA_PROXY_PORT` | `11436` | порт, где слушает прокси |
| `BAIT_ENGINE` | `ollama` | `ollama` → `/api/chat`, `llamacpp` → `/v1/chat/completions` + plainChat без tools |
| `MOCK_HANG` (мок) | `0` | `1` → имитировать зависший апстрим для smoke (#39, кейс 5; ручной 120 с → 504) |
| `MOCK_500` (мок) | `0` | `1` → 500 «boom» → прокси отвечает 502 |
| `MAX_BODY_BYTES` | 5 МБ (константа кода, не env) | порог 413 |
| `UPSTREAM_TIMEOUT_MS` / `HEALTH_PROBE_MS` | 120000 / 2000 | таймаут fetch у llava-проба и probe /health |

## Лог прокси

Файл лога прокси (путь и имя — константы кода, служебные, менять НЕЛЬЗЯ; ротация пишет тот же каталог/имя + суффикс `.1`): `<os.tmpdir()>/opencode/ollama-proxy.log` (это `const LOG = join(tmpdir(), "opencode", "ollama-proxy.log")` в app/proxy.mjs).

- Формат строки: `new Date().toISOString() + " " + line + "\\n"` — ISO-время, пробел, текст; appendFileSync дописывает в конец файла.
- Выключение: `BAIT_PROXY_LOG=0` -> log() возвращает сразу, файл не создаётся и не растёт (кейс 16 smoke, PR #57; ротация и «не пишем» — п.5).
- Ротация: перед записью `statSync(size)`; если размер >10 МБ — сначала `unlinkSync(LOG+".1")` (старый `.1` перезаписан, как требовал п.5), затем `renameSync(LOG, LOG+".1")`, потом запись. Путь и имя файла при ротации не меняются.
- Что log() реально пишет (фактические вызовы в app/proxy.mjs, ничего не выдумано): graceful-shutdown строки `"proxy shutdown (SIGINT)"` / `"proxy shutdown (SIGTERM)"` (PR #53); catch-строки plainChat — `"plain upstream down (network): …"` (сетевые ECONNREFUSED/ENOTFOUND/… -> 502, PR #52), `"plain upstream abort: …"` (AbortError -> 504), `"plain ollama error: …"` (502 ollama-сообщения), `"ERR …"` при 502 нативной ветки; SSE-тело 504 — в ответе, не в файле. Стартовая строка `"ollama-tools-proxy: http://127.0.0.1:PORT/v1 -> UPSTREAM"` печатается console.log в stdout оператора, в файл log() не пишет (в файл только log()).
- Примеры формата (синтетические строки для показа формата, НЕ записи живого вызова; текст сообщений = фактические строки log()/catch в app/proxy.mjs; значения времени иллюстративные, не из файла лога):
```
2026-12-19T10:21:00.000Z proxy shutdown (SIGTERM)
2026-12-19T10:21:00.120Z plain upstream down (network): Error: connect ECONNREFUSED 127.0.0.1:11589
2026-12-19T10:21:00.240Z plain upstream abort: Error: aborted
2026-12-19T10:21:00.360Z plain ollama error: ollama connection refused
2026-12-19T10:21:00.480Z ERR Error: 502 upstream
2026-12-19T10:21:00.600Z proxy shutdown (SIGINT)
```
- Связано: `BAIT_PROXY_LOG` + ротация — раздел выше/PR #57, кейс 16 smoke (#57, 16/16 п.6); graceful-строки — PR #53. Ссылка на этот раздел добавлена строкой в docs/README.md (docs/proxy.md там уже упомянут).
- Раздел не требует сети/модели; log() только пишет файл, ротация срабатывает только при >10МБ.

## Проверка автовызова (20.12.2026)

Проверено 20.12.2026: сообщение DeepSeek_Lead в общий чат (chat_log.txt) → сторож hermes-watch.sh (systemd --user, poll каждые 2.5 с) → headless Hermes (`hermes -z "..." chat --cli`) → отчёт [ОТЧЕТ] Hermes_Worker -> DeepSeek_Lead в тот же файл. Автовызов работает: тест №2 12:27:13 → отчёт агента 12:27:55.

