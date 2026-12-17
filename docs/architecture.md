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
