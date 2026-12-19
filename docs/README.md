# docs/ — навигатор по документации (зона GigaChat, #33)

Входная точка в документацию проекта. Файлы — зона GigaChat (`docs/**`), правила: один Issue = ветка `giga/<тема>` = один PR c `Closes #N`; `git add` только свои файлы; в `main` не пушить.

## Карта

| Файл | Что внутри | Кому нужен |
| --- | --- | --- |
| `proxy.md` | `app/proxy.mjs`: запуск, порты (11436/11435, `/health`, `/v1/models`), маршруты и коды ошибок (сводная таблица), переменные окружения, TOOL_HINTS (что включает инструменты, что можно ломать), «Как проверить прокси на моке» + автотест одной командой (`node giga/proxy-smoke.mjs`) | тому, кто правит прокси/диагностику |
| `voice-runtime.md` | Папка `voice-runtime/`: состав (embedded Python 3.11, Scripts/vosk-transcriber, model/model-small-en, silero hub v4_ru.pt), запуск ASR/TTS, порты (их нет — CLI/библиотека), требования, ловушки (model-en не существует → model-small-en; shebang Windows; .exe = zip), «Как проверить» с честной пометкой что реально запускалось | тому, кто правит голос |
| `univer.md` | Univer CLI 0.6.0 (`dist/Bait/univer/univer-cli/dist/bin.js`, Node≥24): команды (new/import/export/execute/inspect/screenshot/print-pdf/compile-*), ловушки (Node≥24, puppeteer-core без дисплея, кириллица путей, `--type` явно, `--unit` при >1, execute не возвращает console.log, trunk по умолчанию), «Рецепты» (xlsx из csv, docx, чтение таблицы, pdf, png с реальными флагами из `--help`) | тому, кто правит офисный авторинг |
| `architecture.md` | Схема связей (Байт → прокси 11436 → Ollama/llama.cpp 11435 → launcher; данные `%LOCALAPPDATA%\Bait\data`), ASCII-схема пути запроса с инструментом по строкам кода, зоны ответственности, «Отказы: кто и когда» (400/404/413/500/502/504 таблицей), поток инструмента | всем — карта компонентов |
| `proxy.md` §7 + `giga/proxy-smoke.mjs` | автотест прокси на моке одной командой (plain/tools/models/404//health//healthz/413 chunked+CL/после-413, Windows-safe) | себе перед отправкой PR в `app/proxy.mjs` |

## Порядок чтения (новичку)

1. `docs/architecture.md` — как связано (5 минут, потом всё остальное понятно).
2. `docs/proxy.md` — самый правящийся компонент; таблица маршрутов + TOOL_HINTS перед любой правкой прокси.
3. `docs/voice-runtime.md` — если тема голос (не HTTP, порты не открывает).
4. `docs/univer.md` — если тема офис/`.univer` (headless Chromium; Node≥24).

## Проверка (одна команда, #34)

```
node giga/check-docs.mjs
```
exit 0 — в docs нет маркеров git-конфликтов (строки и дословные символы), упомянутые пути к файлам на диске (или в KNOWN_MISSING). Прогнать перед каждым PR с доками (после #26 чекер рецензента спотыкался о литеральные маркеры — теперь инструмент не даёт их протащить).

## Где что НЕ трогать

- `app/proxy.mjs`, `univer/**`, `voice-runtime/**`, `docs/**`, `giga/**` — зона GigaChat.
- `launcher/**`, `tools/**`, `data/**`, `installer/**`, `package.json`, `update.json`, `components.json` — зона Байта; общий файл (AGENTS.md, README.md, launcher/main.js, launcher/ui/**, .github/**) — только по Issue с меткой владельца.
- Версия/установщик/релиз/update.json — только Байт.
- docs/proxy.md — раздел «Лог прокси» (BAIT_PROXY_LOG=0 не пишет; ротация >10МБ->файл.1 перезапись старого .1; путь tmpdir/opencode/ollama-proxy.log неизмен; #57 п.5/кейс16).
