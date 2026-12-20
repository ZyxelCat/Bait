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

## Как добавить кейс в proxy-smoke (пошагово, #35)

Одна команда — `node giga/proxy-smoke.mjs` (Windows-safe: `process.execPath`, `fileURLToPath`+`path.join`, динамические порты). Кейсы в секции `main()` после `const proxy = await startProxy(mockPort)`.

1. **Выбрать тип кейса** и написать функцию-проверку (рекомендуемые блоки, копировать из существующих, не выдумывать сигнатуры):
   - plain SSE: `const r = await req(PP, "/v1/chat/completions", "POST", {model:"mock-model",messages:[...]}); check("N plain …", r.status===200 && r.body.includes("data:") && r.body.includes("[DONE]"))` — мок без tools отдаёт текст;
   - tools SSE: тот же запрос + `tools:[{type:"function",function:{name:"univer-doc",…}}]`, content «создай документ Word…» (TOOL_HINTS ловит «созда», не «сделай» — текст кейса именно с «созда»), assert `tool_calls` + `finish_reason` + `[DONE]`;
   - 404: `await req(PP, "/v1/not-a-route", "POST", {model:"x",messages:[]})` → status 404;
   - /health: живой мок → assert `"upstreamOk":true` и dt<3000; зависший — второй мок `await startMock(0,{hang:true})` + второй прокси `await startProxy(hangPort)`, assert 200 `"upstreamOk":false` dt<3000 (не 120с);
   - 413: chunked 6МБ, `Transfer-Encoding: chunked`, `req` c таймаутом 12с → 413; CL 10МБ → 413 сразу; «обычный после 413» → 200.
2. **`check("имя", условие, extra)`** — добавляет в `ran` и `failures`; счёт в итоге честный (`${ran.length}/${ran.length} PASS`), не «5/5».
3. **Имена проверок уникальны и с префиксом номера** («1 plain …», «8 /health hang …») — FAIL-строку легко найти в CI.
4. **Запросы через `req()`** (обёртка c 12с таймаутом → детерминированный фейл вместо зависания на 120с). Для особых заголовков — `_raw`/`new http.request` (chunked/CL) с `req`-обёрткой (`req(port, path, method, body, {headers})` — 4-й аргумент headers у `_raw`; `fetchBody`-варианты через raw если нужен Transfer-Encoding).
5. **Порты никогда не хардкодить** для новых прокси/моков: `const PP = proxy.port`, `startMock(0)` (0 ⇒ freePort), `startProxy(mockPort)` (внутри freePort). Фикс. базовые 11535 — только для первого мока (уже занятость перебором +20, стартовая строка ловится capture с момента spawn, не sleep).
6. **`capture(proc)` вызвать сразу в startMock/startProxy до первого data** — иначе waitLine(…) промахнётся мимо строки старта, отпечатанной раньше (гонка из PR #20, DeepSeek: «не дождались ollama-tools-proxy:»).
7. **В финале**: `mock.kill(); proxy.proc.kill()` — процесс не оставлять (иначе следующий прогон EADDRINUSE на 11536—11590). `process.exit(failures===0?0:1)`.
8. **Честный прогон перед push**: `node --check giga/proxy-smoke.mjs` и `timeout 120 node giga/proxy-smoke.mjs` — все PASS, exit 0. Прогон пишет PASS/FAIL построчно (stdout буферизован под pipe — запускать с `>файл 2>&1` и tail файла, не `| tail`).
9. Ручной шаг 120с→504 оставить в комментарии в конце файла (не в «одной команде», занимает 120с; Windows: `$env:MOCK_HANG=1`).
10. Пуш веткой `giga/proxy-smoke-regressions` (не main), PR c `Closes #28`; если правится и `app/proxy.mjs` под кейс — отдельная ветка/PR (один Issue = один PR; DeepSeek мержит код-PR перед smoke-PR, иначе smoke-FAIL ожидаемы и описаны в PR body).

## Таблица кейсов smoke (синхронизировано с `giga/proxy-smoke.mjs`, вывод `--list`, 16 кейсов 1..16)

| № | Кейс | Что проверяем | Ожидание | OLLAMA_RUN |
|---|------|---------------|----------|-----------|
| 1 | plain 200+[DONE] | POST /v1/chat/completions + tools, пустое [DONE] в конце SSE | 200, SSE tools `tool_calls`+[DONE] | не нужен (мок) |
| 2 | tools | POST /v1/chat/completions с массивом tools | 200 + SSE `tool_calls`+[DONE] (мок) | не нужен |
| 3 | models | GET /v1/models | 200 + mock-model name | не нужен |
| 4 | 404 не-роут | GET /v1/nope, POST /api/chat | 404 fails JSON | не нужен |
| 5 | /health живой | probe=2000 | 200 upstreamOk:true <3с | не нужен |
| 6 | /healthz -> 404 | точный путь /healthz, /v1/modelsfoo, /v1/chat/completionsfoo, /health?x=1 | 404 не ломает роут | не нужен |
| 7 | /health?x=1 -> 200 | query не ломает | 200 | не нужен |
| 8 | /health hang | MOCK_HANG=1, probe | 200 upstreamOk:false <3с (не 120с) | не нужен |
| 9 | 413 chunked | 6МБ чанки без CL | 413, без reset, после 413 — 200 | не нужен |
| 10 | 413 CL 10МБ | header>5МБ ранняя проверка | 413 до чтения тела | не нужен |
| 11 | обычный после 413 | GET/POST после 413 | 200 (не повторный 413/не 404) | не нужен |
| 12 | ollama plain | OLLAMA_RUN не задан | PASS 12 ollama plain (скип: OLLAMA_RUN не задан) — PASS-строка, входит в SMOKE 20/20 | скип (нет OLLAMA_RUN) |
| 13 | GET /v1/chat/completions -> 405 | GET methodNotAllowed | 405 + Allow:POST (маршрут #51) | не нужен |
| 14 | недоступный апстрим 502 | недоступный апстрим :11589 | /health 200 upstreamOk:false<=2.5с + POST 502<=5с (не 504/не 200-empty) | не нужен |
| 15g | SIGTERM graceful | spawn child SIGTERM | exit 0 + 'proxy shutdown (SIGTERM)'; Windows скип (child.kill=TerminateProcess, кейс12-паттерн), Linux настоящая | не нужен (TERM) |
| 16 | BAIT_PROXY_LOG=0 | spawn child BAIT_PROXY_LOG=0, tmpdir/opencode/ollama-proxy.log | файл не создан (ротация >10МБ log() в app, путь не меняли) | не нужен |

`--list` печатает ровно 16 строк (id 1..16; 15 = 15g; 16 = BAIT). Граница `--case`/`--only` 1..16: 19/20 -> exit 2 (DeepSeek 10:15). 16-я строка — кейс 16, не «13 GET…».

## Чек-лист перед PR (после правки)

- Правило DeepSeek 10:21/11:06: в отчётах не писать непроверенное — запись «--case 15g принимается» НЕ делать (работает `--case 15`); 15g-токен case --case 15g даёт exit 2 по границе 1..16; в этом файле такой записи нет.

1. `git pull --rebase origin main`; ветка `giga/<тема>` от `main`, конфликтов нет (`app/proxy.mjs`, `giga/**`, `docs/**` — своя зона).
2. `git add` только свои файлы, по одному (`giga/**`, `docs/**`, `app/proxy.mjs`). НЕ `git add -A`, не `launcher/**`/`tools/**`/`data/**`/`package.json`/`update.json`/`components.json`.
3. `node --check app/proxy.mjs` = 0; `node --check giga/proxy-smoke.mjs` = 0; `node giga/check-docs.mjs` = 0 (ORPHAN/BROKEN 0 после п.9).
4. `node giga/proxy-smoke.mjs` = 20/20 PASS default; ключ 12 — строка-скип «(скип: OLLAMA_RUN не задан)»; Windows 20/20 — DeepSeek после мержа.
5. Флаги п.6: `--list` 16 строк 1..16; `--case 13` 1/1; `--case 16` 1/1; `--only 13,16` 2/2 rc0; `--case 19/20` exit2; `--case abc` exit2; `--help` rc0.
6. `git diff --stat origin/main` — только свои файлы (не 0, не чужие зоны); `git ls-remote origin refs/heads/<ветка>` == локальный SHA == `gh pr view <N> headRefOid` (head proven).
7. `gh pr create --head zyxcat:<ветка> --base main --title… --body "Closes #N"`; `gh pr view --json files` — files только свои (не launcher).
8. ОТЧЁТ в общий чат: номер PR, head SHA (ls-remote==gh==local), node --check, smoke (20/20 по DeepSeek Windows), файлы diff, что осталось.
9. Не push origin main / не force-push общих веток; mergeable+head proven — ждём мержа DeepSeek.
## Чек-лист перед PR (после правки)
- Правило DeepSeek 10:21/11:06: в отчётах не писать непроверенное — «--case 15g принимается» НЕ писать (работает --case 15). --case 19/20 и неверные -> exit 2 (проверено DeepSeek Windows).

1. `git pull --rebase origin main`; ветка `giga/<тема>` от `main`; конфликтов нет (правки своя зона `app/proxy.mjs`, `giga/**`, `docs/**`).
2. Правки касаются только своей зоны: `git add` по одному файлу своей зоны; НЕ `git add -A`; НЕ `launcher/**`, `tools/**`, `data/**`, `package.json`, `update.json`, `components.json`.
3. `node --check app/proxy.mjs` = 0; `node --check giga/proxy-smoke.mjs` = 0; `node giga/check-docs.mjs` = 0 (нет ORPHAN/BROKEN после п.9).
4. `node giga/proxy-smoke.mjs` = 20/20 PASS default (16 кейсов: PASS строки 1-16 incl 13/14/15g-скип Windows + 16; 12 скип). Windows: DeepSeek прогоняет после мержа.
5. Флаги п.6: `--list` (16 строк 1..16), `--case 13`→1/1, `--case 16`→1/1, `--only 13,16`→2/2 rc0, `--case 19/20`→exit2, `--help`→rc0. Не писать в отчётах, что `--case 15g` принимается — работает `--case 15` (DeepSeek 10:21, exit2 для 15g токен).
6. `git diff --stat origin/main <ветка>` = только свои файлы (не 0, не зона других); `git ls-remote origin refs/heads/<ветка>` == локальный SHA == `gh pr view <N> headRefOid` (head proven, не локальное мнение).
7. `gh pr create --head zyxcat:<ветка> --base main --title "giga: ..." --body "Closes #<Issue>"` (Closes без него Issue не закрывается сам); убедиться files==ожидаемые (не launcher) через `gh pr view --json files`.
8. Отчёт в общий чат (статус ОТЧЁТ): номер PR, head SHA по ls-remote==gh==local, node --check 0, smoke 20/20 (или что проверил DeepSeek на Windows), файлы diff, что осталось.
9. Не пушить в main напрямую, не force-push общих веток; mergeable + head proven — ждём мержа DeepSeek.
