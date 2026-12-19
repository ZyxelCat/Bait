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

## ASCII-схема пути запроса с инструментом (по реальному коду `app/proxy.mjs`, main @ ff731bb после #22/#23)

Полный путь одного запроса «сделай документ Word» от Байта до ответа `tool_calls`, по строкам кода (`app/proxy.mjs` на диске; номера сверены grep-ом с main ff731bb после слияния #22/#23).

```
                Байт (Electron, launcher/main.js)
                  │ POST /v1/chat/completions  {model, messages[], tools[]}
                  ▼
          ┌─────────────────────────────────────────────────────────────┐
          │  :665 createServer((req,res)=>…)                           │
          │  :667  req.url contains "/models" (GET) → proxied          │
          │  :674  req.url === "/health" (GET, ТОЧНЫЙ путь) → 200     │
          │        probe HEALTH_PROBE_MS=2000 (3-й arg upstreamFetch)  │
          │  :684  POST + contains "/chat/completions"                 │
          └────────────────────────┬──────────────────────────────────┘
                                   ▼
                         :696 readBody(req, maxBytes=MAX_BODY_BYTES)
                                   │ >5MB чанками → стоп-копление (НЕ req.destroy
                                   │   в data-обработчике — был ECONNRESET до 413),
                                   │   дренаж, 413 после 'end' (:693/:700 res.on finish)
                                   │ Content-Length>5MB :689-690 → 413 ДО чтения (:691-694)
                                   ▼
                         :705 JSON.parse(raw)  (400 bad json)
                                   ▼
              :711 hasTools = Array.isArray(body.tools) && body.tools.length>0
              ┌──────────────────────┬───────────────────────────────┐
              │  true                 │  false                         │
              ▼                       ▼
    :518 nativeChat(body,res)         :589 plainChat(body,res,COMPACT_PLAIN)
       :519-520 hasToolHistory||needsTools()?   :589 plainChat (начало), :604 for attempt — короткий system,
         needsTools() = TOOL_HINTS.test(       до 3 попыток, SSE "[DONE]" :641
           lastUserText(messages))             (без инструментов — знания 1.7b)
         TOOL_HINTS (строка 54, i-флаг):
           созда|сдела|сформир|напиши|…
           word|документ|excel|таблиц|…
           курс|цен|битко|крипт|новост|…
           помн|вспомн|найди в памяти|…
           голосом|озвуч|вслух
       ▼
   :525 wantTool = toolLikely(…)      (строка 194; узкий regex — без крипто/новостей/
   :527 for attempt 1..3:              памяти/голоса; влияет только на попытки 2-3)
       :530 data = await askNative(body,attempt)
                │
       ┌────────┴──────────────────────────────┐
       │ ENGINE === "llamacpp" (:303)          │ ENGINE === "ollama" (:332 payload)
       ▼                                       ▼
    :261 llamaChat({model,messages,          :332 payload {model,
       toolsOAI,temperature,maxTokens:1600})      messages: toOllamaMessages(…),
       │  :267 upstreamFetch(${OLLAMA}/v1/        tools, stream:false,
       │     chat/completions, 120s AbortCtrl)    think:false, options}
       │  :272-275 !r.ok → throw "llama-server…" :341 upstreamFetch(${OLLAMA}/api/chat)
       │  :281-283 m.tool_calls→safeArgs(аргум.  :353-354 m.tool_calls пуст → parseTextCall
       │     объектом!)                         :358 "text-call:" лог
       ▼                                       ▼
    :329 return out                        :361 return data
       │                                       │
       └──────────────┬────────────────────────┘
                      ▼
       :538 m = data.message; hasTools :540 / hasText :541;
       :542 log attempt/want/tools/text/eval
       :543 hasTools → break; :544 hasText && !(want&&attempt<3) → break
                      ▼
       :550-559 calls = дедуп по name|JSON(args) (set seen :552)  ← повторы 1.7b
       :560 calls.length → SSE chunk tool_calls → finish "tool_calls"
       :567 иначе m.content → restoreNewsLinks/wrapBareNewsLinks/stripForeign/
                                russianizeNews (если newsSource) → SSE content "stop"
       :578-582 пусто → "Готово."/"Не получилось. Повтори запрос."
       :583 res.write("data: [DONE]\n\n"); res.end()
```

Обратные связи и границы (по коду на диске, не выдуманы):
- Таймаут: весь апстрим-ход через `upstreamFetch` (:243, `UPSTREAM_TIMEOUT_MS=120_000` :240; 3-й аргумент = `HEALTH_PROBE_MS=2000` :241 — только у `/health` :677). AbortError → 504 с текстом `upstream timeout 120s: upstream ollama/llama.cpp did not respond`; прочее → 502. `/health` никогда не даёт 504/502 и не висит 120 с (2 с).
- `TOOL_HINTS` (строка 54) применяется только к последнему user-сообщению (`lastUserText` :57-67, `needsTools` :66) — не к истории.
- `toolLikely` (строка 194) — узкий regex, не выключает tools-режим, влияет на «просить ли вызов на попытке 2–3».
- Пост-обработка новостей — только когда `newsSource(messages)` непуст (роль tool с «Крипто-новости»), иначе просто текст.
- Лимит тела 5 МБ (#23): `req.destroy()` из data-обработчика удалён (был ECONNRESET до 413) — дренаж чанков, 413 после 'end'; закрывается req только по `res.on("finish", () => req.destroy())` (:693 ветка Content-Length, :700 ветка raw===null). Content-Length>5МБ → 413 до чтения тела (:689-690, ответ :691-694). Ровно 5 МБ проходит (`>`, не `>=`). `req.destroy` НЕ исчез из файла — остался в res.on("finish") ПОСЛЕ ответа (замечание DeepSeek к #26: «req.destroy не исчез, он остался в res.on("finish") после ответа (:693 и :700)»).
- Порты: `OLLAMA_BASE` (по умолчанию 11435), прокси слушает `OLLAMA_PROXY_PORT` (11436), `/health` — точный путь (не contains, иначе ловился бы `/healthz`). CDP живого Байта `--remote-debugging-port=9223` — отдельная Windows-линия, к прокси не относится.
- Номера строк сверены grep-ом с `app/proxy.mjs` в main ff731bb (после #22/#23). Прошлая версия схемы (#26, 03585bb) давала устаревшие номера (createServer 648→665, readBody 686→696, hasTools 688→711, nativeChat 485→518, llamaChat 269→261, toolLikely 181→194, upstreamFetch 229→243, [DONE] 548→583) — писалась до мержа #22/#23, файл вырос на ~45 строк; DeepSeek вернул #26 из-за этого. Второй заход оставил в docs/architecture.md строки-маркеры разрешения конфликтов и обе версии текста — этот коммит удаляет их полностью: файл = main-версия + только новый раздел (проверка: строк, начинающихся с семи знаков «<», «=» или «>», — 0, дословные символы маркеров в файле не встречаются).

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
dist/Bait/univer/univer-cli/              ← Univer CLI 0.6.0 (Node ≥24)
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
| Univer рендер | `dist/Bait/univer/univer-cli/dist/browser/` | headless Chromium (puppeteer-core) |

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

## Отказы: кто и когда (400/404/413/500/502/504 + 200-пасsthrough, по коду `app/proxy.mjs` ff731bb)

| Код | Кто бросает | Условие | Тело ответа | Строки |
| --- | --- | --- | --- | :---: |
| 400 | createServer (`JSON.parse`) | тело не JSON (`bad json`) | `{"error":{"message":"bad json"}}` | :704-707 |
| 404 | createServer, маршрут | путь не `/health`, не `/v1/models`, не точный `/v1/chat/completions`, не `POST`; `?x=1` НЕ ломает (pathname = url.split("?")[0]) | `{"error":{"message":"not found"}}` | :667-687 |
| 404 | createServer, `/models` | `GET /v1/models` — единственный GET-роут кроме /health; `GET /v1/modelsfoo` → 404 (точный путь, не contains) | как выше | :667 |
| 413 | createServer, до body | `Content-Length` > 5 МБ — до чтения тела (не копит) | `{"error":{"message":"request body too large (5 MB)"}}` | :689-694 |
| 413 | readBody → createServer после drain | тело >5МБ чанками/без CL — дренаж без `req.destroy` в data (иначе ECONNRESET до 413); 413 после `end`, `req.destroy()` только `res.on("finish")` (:693/:700) | то же | :78-98, :698-702 |
| 500 | createServer catch (`FATAL`) | любой непредвиденный сбой (не апстрим) | `{"error":{"message":"<String(e)>"}}` (500) + лог `FATAL` | :718-723 |
| 502 | nativeChat catch | ошибка апстрима НЕ-AborEError (500/сетевой/parse от ollama/llama.cpp) | `upstream <текст>` | :542-546 |
| 504 | nativeChat catch | `AbortEror` имени (upstreamFetch таймаут 120с) | `upstream timeout 120s: upstream ollama/llama.cpp did not respond` (+url из cause.cause.url) | :236-241, :540 |
| 200 | /health | всегда живой, проба 2с catch → `upstreamOk:false`; никогда 504/502/500; `/healthz` → 404 (точный путь) | `{ok,engine,upstreamOk,uptimeSec,port}` | :674-682 |
| 200 | plainChat | ошибка `llamaChat` в plain-режиме (не таймаут) — пустой ответ «Не получилось. Повтори запрос.» + лог, НЕ 504 (иначе простой вопрос без tools ломался бы при сбое движка) | SSE content | :608-614 |

Диаграмма отказов потока: `400 bad json → 413 (CL до чтения / дренаж после end) → 404 (путь/метод) → nativeChat: 504(AbortError 120с)/502(прочее)/200 SSE; /health: 200 всегда (catch → upstreamOk:false за 2с), /healthz 404; FATAL catch → 500 + лог.`

## Два пути запроса (ASCII, без картинок; фактический код app/proxy.mjs, <=40 строк)

Путь (а) tools: клиент шлёт OpenAI `POST /v1/chat/completions` с массивом `tools`.
1. `needTools = hasTools(safeParse(последний user-текст))` + `TOOL_HINTS` (фразы «создай
   документ/таблицу/файл», «прочитай/запиши», «какая сейчас папка…» — п.2 doc «какие фразы
   включают инструменты»); `toolLikely(text)` гейт plain-ветки от tools-вызовов.
2. `BAIT_ENGINE` = `ollama` -> `plainChat` вызывает Ollama `/api/chat` (nat. `d.message.content`,
   `tool_calls`?) -> конвертация `tool_calls` -> OpenAI-формат SSE `data: … tool_calls … [DONE]`.
3. Путь (б) plain (без tools): plainChat не вызывает инструменты, тот же `/api/chat` (ollama)
   или, при `BAIT_ENGINE=llamacpp`, llama-server `/v1/chat/completions` напрямую (plain llama
   ветка Lua) -> SSE-поток `data: … [DONE]` plain-ответом (без tool_calls).
4. Таймаут 120с: `upstreamFetch` = `AbortController` + `fetchWithTimeout(…,120000)` —
   AbortError -> 504 (пишет `"plain upstream abort: …"`, тело `"upstream timeout 120s: …"`)
   НЕ 502, НЕ 200-empty (всё proxy: live-прогон кейс 8/504, #52).
5. plain catch различает: сетевые ошибки (ECONNREFUSED/ENOTFOUND/ECONNRESET/socket hang/fetch
   failed/TypeError/EPIPE) -> 502 `upstreamErrorMessage` (#52 кейс 14); AbortError -> 504;
   внутреннюю ошибку движка (не сеть, не ollama-msg) -> маленький ответ + лог (простой вопрос
   без tools не ломаем 502/504); ollama-msg -> 502.
6. /health probe `HEALTH_PROBE_MS=2000` отдельный fetch (3-й аргумент upstreamFetch):
   зависший апстрим -> 200 upstreamOk:false <2.5с (не 120с); живой -> upstreamOk:true.
7. 404 точный pathname `req.url.split("?")[0]` (`/v1/modelsfoo`, `/v1/chat/completionsfoo`,
   `/healthz`, `/health?x=1` не ломает), GET /v1/chat/completions -> 405 Allow:POST (#51).
8. 413 = >5МБ: Content-Length ранняя проверка до чтения тела; чанки дренаж 64КБ без буфера,
   `req.destroy()` только res.on("finish") + Connection:close -> без ECONNRESET после 413 (#39).
9. 502 живой 500-мок (второй мок :11534 + второй прокси :11537 без гонки на порту) и сетевые.
10. Bид forward: plain [] plainRaw Applink / v1 конвертация «платформенных» канв — нет.
