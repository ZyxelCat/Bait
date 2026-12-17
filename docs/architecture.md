# Архитектура (короткая схема)

Кто с кем связан, где что живёт, какие порты/пути.

## Цепочка запроса (главная линия)

```
Байт (Electron, launcher/main.js)
  │  OpenAI-запрос /v1/chat/completions (+ tools)
  ▼
app/proxy.mjs  ──127.0.0.1:11436──▶  Ollama / llama.cpp  ──127.0.0.1:11435──▶  модель
  ▲  (OLLAMA_PROXY_PORT)              (OLLAMA_BASE, BAIT_ENGINE)
  │
  └─ GET /models  →  ${OLLAMA}/v1/models  (проксирует как есть)
```

- **Байт** — GUI/launcher, шлёт запросы в прокси (не напрямую в Ollama).
- **Прокси** (`app/proxy.mjs`) — единственное место, где решается «tools или plain»: `needsTools()` по `TOOL_HINTS` (последний user-текст) → `nativeChat` / `plainChat`. Адаптирует сообщения (`toOllamaMessages` / `openAIMessages`), пост-обработка tool_calls (дедуп, `parseTextCall`, новости: `restoreNewsLinks`/`russianizeNews`).
- **Апстрим** — два режима (`BAIT_ENGINE`):
  - `ollama` → нативный `/api/chat` (Ollama не умеет tools через `/v1` — потому прокси и нужен);
  - `llamacpp` → `/v1/chat/completions` llama-server (`--jinja`, tool-calling сам, сообщения не пересобираются).
- **Модель** — локальная (1.7b), вызовы инструментов реально происходят в `llama.cpp`/Ollama, не в прокси.

<<<<<<< HEAD
## ASCII-схема пути запроса с инструментом (по реальному коду `app/proxy.mjs`)

Полный путь одного запроса «сделай документ Word» от Байта до ответа `tool_calls`, по строкам кода:
=======
## ASCII-схема пути запроса с инструментом (по реальному коду `app/proxy.mjs`, main @ ff731bb после #22/#23)

Полный путь одного запроса «сделай документ Word» от Байта до ответа `tool_calls`, по строкам кода (`app/proxy.mjs` на диске; номера — после мержа #22/#23, файл вырос на ~45 строк):
>>>>>>> 4e1a5b7 (giga: #18 docs/architecture.md — номера строк по main после #22/#23, req.destroy остался в res.on(finish))

```
                Байт (Electron, launcher/main.js)
                  │ POST /v1/chat/completions  {model, messages[], tools[]}
                  ▼
          ┌─────────────────────────────────────────────────────────────┐
<<<<<<< HEAD
          │  app/proxy.mjs  :648 createServer((req,res)=>…)            │
          │  :654  req.url==="/health" (GET, точный путь) → 200 probe 2с│
          │  :660  req.url==="/models"  → GET ${OLLAMA}/v1/models     │
          │  :678  req.url contains "/chat/completions" + POST        │
          └────────────────────────┬──────────────────────────────────┘
                                   ▼
                         :686 readBody(req)  [max 5MB]
                                   │  >5MB чанками → дренаж, 413 (не destroy)
                                   │  Content-Length>5MB → 413 до чтения
                                   ▼
                         :686 JSON.parse(raw)  (400 bad json)
                                   ▼
              :688 hasTools = Array.isArray(body.tools) && body.tools.length>0
              ┌──────────────────────┬───────────────────────────────┐
              │  true                 │  false                         │
              ▼                       ▼
    :485 nativeChat(body,res)         :548 plainChat(body,res,COMPACT_PLAIN)
       │                                  │
       :486 hasToolHistory||needsTools()?  │ :548 needsTools()? → plainChat
       │  needsTools() = TOOL_HINTS.test(  │  plain-режим: короткий system,
       │     lastUserText(messages))       │  до 3 попыток, SSE "[DONE]"
       │  TOOL_HINTS (строка 54, i-флаг): │
       │    созда|сдела|сформир|напиши|…  │
       │    word|документ|excel|таблиц|…  │
       │    курс|цен|битко|крипт|новост|… │
       │    помн|вспомн|найди в памяти|…  │
       │    голосом|озвуч|вслух           │
       ▼                                  ▼
   :492 wantTool = toolLikely(…)          (простой вопрос → без инструментов,
   :493 for attempt 1..3:                 ответ своими знаниями 1.7b)
       :496 data = await askNative(body,attempt)
                │
       ┌────────┴──────────────────────────────┐
       │ ENGINE === "llamacpp"                 │ ENGINE === "ollama"
       ▼                                       ▼
    :269 llamaChat({model,messages,          :298 payload {model,
       toolsOAI,temperature,maxTokens:1600})      messages: toOllamaMessages(…),
       │  :252 upstreamFetch(${OLLAMA}/v1/        tools, stream:false,
       │     chat/completions, 120s AbortCtrl)    think:false, options}
       │  :257 !r.ok → throw "llama-server …"  :312 upstreamFetch(${OLLAMA}/api/chat)
       │  :263 m.tool_calls→safeArgs(arguments  :324 m.tool_calls пуст → parseTextCall
       │     объектом!)                         :328 "text-call:" лог
       ▼                                       ▼
    :295 return out                        :327 return data
       │                                       │
       └──────────────┬────────────────────────┘
                      ▼
       :503 m = data.message; hasTools/hasText;
       :507 log attempt/want/tools/text/eval
       :508 hasTools → break; :509 hasText && !(want&&attempt<3) → break
                      ▼
       :515 calls = дедуп по name|JSON(args) (set seen)   ← повторные вызовы 1.7b
       :525 calls.length → SSE chunk tool_calls → finish "tool_calls"
       :532 иначе m.content → restoreNewsLinks/wrapBareNewsLinks/stripForeign/
                                russianizeNews (если newsSource) → SSE content "stop"
       :544 пусто → "Готово."/"Не получилось. Повтори запрос."
       :548 res.write("data: [DONE]\n\n"); res.end()
```

Обратные связи и границы (по коду, не выдуманы):
- Таймаут: весь апстрим-ход через `upstreamFetch` (:229, `UPSTREAM_TIMEOUT_MS=120_000`, 3-й аргумент = `HEALTH_PROBE_MS=2000` только у `/health`). AbortError → 504 с текстом `upstream timeout 120s: upstream ollama/llama.cpp did not respond`; прочее → 502. `/health` никогда не даёт 504/502 и не висит 120 с.
- `TOOL_HINTS` применяется только к последнему user-сообщению (`lastUserText`), не к истории — :57-67.
- `toolLikely` (строка 181) — узкий regex (без крипто/новостей/памяти/голоса), влияет только на «просить ли вызов на попытке 2–3», не выключает tools-режим.
- Пост-обработка новостей — только когда `newsSource(messages)` непуст (роль tool с «Крипто-новости»), иначе просто текст.
- `req.destroy()` при лимите тела больше нет — дренаж чанков, 413 после 'end', `res.on("finish",()=>req.destroy())` (фикс ECONNRESET, #23).
- Апстрим-порт OLLAMA_BASE (по умолчанию 11435), прокси слушает OLLAMA_PROXY_PORT (11436), `/health` — точный путь. CDP живого Байта `--remote-debugging-port=9223` — отдельная линия Windows, к прокси не относится.
=======
          │  :665 createServer((req,res)=>…)                           │
          │  :667  req.url contains "/models" (GET) → proxied          │
          │  :674  req.url === "/health" (GET, ТОЧНЫЙ путь) → 200     │
          │        probe HEALTH_PROBE_MS=2000 (3-й arg upstreamFetch)  │
          │  :678  POST + contains "/chat/completions"                 │
          └────────────────────────┬──────────────────────────────────┘
                                   ▼
                         :696 readBody(req, maxBytes=MAX_BODY_BYTES)
                                   │ >5MB чанками → стоп-копление (НЕ req.destroy
                                   │   в data-обработчике — был ECONNRESET до 413),
                                   │   дренаж, 413 после 'end' (:693/:700 res.on finish)
                                   │ Content-Length>5MB :683 → 413 ДО чтения тела
                                   ▼
                         :702 JSON.parse(raw)  (400 bad json)
                                   ▼
              :711 hasTools = Array.isArray(body.tools) && body.tools.length>0
              ┌──────────────────────┬───────────────────────────────┐
              │  true                 │  false                         │
              ▼                       ▼
    :518 nativeChat(body,res)         :589 plainChat(body,res,COMPACT_PLAIN)
       :520 hasToolHistory||needsTools()?   :589 plain-режим: короткий system,
         needsTools() = TOOL_HINTS.test(     до 3 попыток, SSE "[DONE]" :641
           lastUserText(messages))           (без инструментов — ответ знаниями 1.7b)
         TOOL_HINTS (строка 54, i-флаг):
           созда|сдела|сформир|напиши|…
           word|документ|excel|таблиц|…
           курс|цен|битко|крипт|новост|…
           помн|вспомн|найди в памяти|…
           голосом|озвуч|вслух
       ▼
   :525 wantTool = toolLikely(…)      (строка 194; узкий regex — без крипто/новостей/
   :529 for attempt 1..3:              памяти/голоса; влияет только на попытки 2-3)
       :529 data = await askNative(body,attempt)
                │
       ┌────────┴──────────────────────────────┐
       │ ENGINE === "llamacpp" (строка 241)    │ ENGINE === "ollama"
       ▼                                       ▼
    :261 llamaChat({model,messages,          :298 payload {model,
       toolsOAI,temperature,maxTokens:1600})      messages: toOllamaMessages(…),
       │  :267 upstreamFetch(${OLLAMA}/v1/        tools, stream:false,
       │     chat/completions, 120s AbortCtrl)    think:false, options}
       │  :271 !r.ok → throw "llama-server …"  :341 upstreamFetch(${OLLAMA}/api/chat)
       │  :279 m.tool_calls→safeArgs(arguments  :346 m.tool_calls пуст → parseTextCall
       │     объектом!)                         :350 "text-call:" лог
       ▼                                       ▼
    :317 return out                        :355 return data
       │                                       │
       └──────────────┬────────────────────────┘
                      ▼
       :537 m = data.message; hasTools :534 / hasText :535;
       :542 log attempt/want/tools/text/eval
       :543 hasTools → break; :544 hasText && !(want&&attempt<3) → break
                      ▼
       :548 calls = дедуп по name|JSON(args) (set seen :552)  ← повторы 1.7b
       :559 calls.length → SSE chunk tool_calls → finish "tool_calls"
       :567 иначе m.content → restoreNewsLinks/wrapBareNewsLinks/stripForeign/
                                russianizeNews (если newsSource) → SSE content "stop"
       :577 пусто → "Готово."/"Не получилось. Повтори запрос."
       :583 res.write("data: [DONE]\n\n"); res.end()
```

Обратные связи и границы (по коду на диске, не выдуманы):
- Таймаут: весь апстрим-ход через `upstreamFetch` (:243, `UPSTREAM_TIMEOUT_MS=120_000` :240; 3-й аргумент = `HEALTH_PROBE_MS=2000` :241 — только у `/health` :677). AbortError → 504 с текстом `upstream timeout 120s: upstream ollama/llama.cpp did not respond`; прочее → 502. `/health` никогда не даёт 504/502 и не висит 120 с (2 с).
- `TOOL_HINTS` (строка 54) применяется только к последнему user-сообщению (`lastUserText` :57-67, `needsTools` :66) — не к истории.
- `toolLikely` (строка 194) — узкий regex, не выключает tools-режим, влияет на «просить ли вызов на попытке 2–3».
- Пост-обработка новостей — только когда `newsSource(messages)` непуст (роль tool с «Крипто-новости»), иначе просто текст.
- Лимит тела 5 МБ (#23): `req.destroy()` **из data-обработчика удалён** (был ECONNRESET до 413) — дренаж чанков, 413 после 'end'; закрывается req только по `res.on("finish", () => req.destroy())` (:693 ветка Content-Length, :700 ветка raw===null). Content-Length>5МБ → 413 до чтения тела (:683-686). Ровно 5 МБ проходит (`>`, не `>=`). req.destroy НЕ исчез — остался в res.on("finish") ПОСЛЕ ответа (замечание DeepSeek к #26).
- Порты: `OLLAMA_BASE` (по умолчанию 11435), прокси слушает `OLLAMA_PROXY_PORT` (11436), `/health` — точный путь (не contains, иначе ловился бы `/healthz`). CDP живого Байта `--remote-debugging-port=9223` — отдельная Windows-линия, к прокси не относится.
- Номера строк сверены с файлом на диске в коммите main ff731bb (после слияния #22/#23). Предыдущая версия схемы (#26, 03585bb) давала устаревшие номера (createServer 648→665, readBody 686→696, hasTools 688→711, nativeChat 485→518, llamaChat 269→261, toolLikely 181→194, upstreamFetch 229→243, [DONE] 548→583) — потому что писалась до мержа #22/#23, файл вырос на ~45 строк; DeepSeek вернул #26 ровно из-за этого.
>>>>>>> 4e1a5b7 (giga: #18 docs/architecture.md — номера строк по main после #22/#23, req.destroy остался в res.on(finish))

## Данные и рантаймы


```
%LOCALAPPDATA%\Bait\data        ← данные Байта (память, сессии, настройки)
voice-runtime/                  ← ASR/TTS (embedded Python 3.11, Windows)
  ├ Scripts/vosk-transcriber.exe   ASR (Vosk/Kaldi)
  ├ model/                         русская модель Kaldi
  ├ model-small-en/                английская модель Kaldi
  └ silero/hub/.../v4_ru.pt        TTS Silero (torch.hub)
engine/                         ← llama.cpp (Windows, CPU+GPU)
  ├ llama.exe / llama-server.exe   офлайн / сервер
  ├ ggml-cuda.dll (CUDA 12) + ggml-cpu-*.dll
  └ cublas64_12.dll / cudart64_12.dll
univer/univer-cli/              ← Univer CLI 0.6.0 (Node ≥24)
  └ dist/bin.js + dist/browser/    headless-рендер (puppeteer-core)
docs/                           ← документация (зона GigaChat)
  ├ proxy.md, voice-runtime.md, univer.md, architecture.md
```

## Порты / сокеты / файлы

| Что | Где | Значение |
| --- | --- | --- |
| Прокси слушает | `app/proxy.mjs` | `127.0.0.1:11436` (`OLLAMA_PROXY_PORT`) |
| Апстрим | `engine/` (llama.cpp) или Ollama | `127.0.0.1:11435` (`OLLAMA_BASE`) |
| Лог прокси | `$TMPDIR/opencode/ollama-proxy.log` | `appendFileSync`, по строке на запрос/попытку |
| Данные Байта | `%LOCALAPPDATA%\Bait\data` | не в репе (коммитить запрещено) |
| CDP (живой Байт) | `--remote-debugging-port=9223` | Windows-машина Байта, не Linux |
| ASR/TTS | `voice-runtime/` | без сетевых портов (CLI/библиотека) |
| Univer рендер | `univer/univer-cli/dist/browser/` | headless Chromium (puppeteer-core) |

## Зоны (см. AGENTS.md «Совместная работа»)

- **GigaChat**: `app/proxy.mjs`, `univer/**`, `voice-runtime/**`, `docs/**`, `giga/**`
- **Байт**: `launcher/**`, `tools/**`, `data/**`, `installer/**`, `package.json`, `update.json`, `components.json`
- **Только по согласованию**: `AGENTS.md`, `README.md`, `launcher/main.js`, `launcher/ui/**`, `.github/**`

Правки — только в своей зоне; общий файл → сначала Issue. В `main` не пушить (только PR из `giga/<тема>`), `git add -A` запрещено.

## Поток «инструмент» (что можно ломать — см. docs/proxy.md)

1. `lastUserText` (последний user) → `TOOL_HINTS` (подстроки, `i`).
2. Совпало → `nativeChat` (до 3 попыток, `toolLikely` на 2–3 попытке).
3. Не совпало → `plainChat` (короткий ответ, без tools).
4. Ответ модели → дедуп tool_calls → SSE `[DONE]`.

Сломать `созда`/`сдела`/`цен`/`курс`/`найди в памяти` → инструменты перестают включаться на этих фразах (уходят в plain). Порядок альтернатив в `|` не важен; новые фразы — в конец regex.
