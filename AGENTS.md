# AGENTS.md — Bait (windows-project)

## Стек

- **Electron 38** (`package.json`: `"start": "electron ."`, `main: launcher/main.js`). Собранный Windows-бандл: `Bait.exe`, Chromium/Electron DLL (`ffmpeg.dll`, `vk_swiftshader.dll`, `vulkan-1.dll`, `d3dcompiler_47.dll`, `icudtl.dat`, `*.pak`).
- **app/proxy.mjs** — единственный исходник в `app/` (ESM, сетевой прокси).
- **engine/** — llama.cpp (Windows): `llama.exe`, `llama-server.exe`, `llama-cli.exe`, `ggml-cuda.dll` (CUDA 12), `cublas64_12.dll`, `cudart64_12.dll`, набор `ggml-cpu-*.dll` под микроархитектуры, `libomp.dll`, `mtmd.dll`. Выбор бэкенда — маркеры `.bait-engine-cpu` / `.bait-engine-cuda`.
- **voice-runtime/** — Python 3.11 embedded (`python.exe`, `python311.dll`, `python311.zip`) + модели: `model/`, `model-en/` (Kaldi: `final.raw`, `G.carpa`, `G.fst`, `ivector/`, `rescore/`, `rnnlm/`), `silero/` (TTS `v4_ru.pt`, `silero.py`), `Scripts/` (`vosk-transcriber.exe`, `torchrun.exe`, `srt-*`). ASR/TTS: Silero + Vosk + Kaldi.
- **univer/univer-cli/** — Univer CLI 0.6.0 (ESM, `dist/bin.js`; зависимости: `puppeteer-core`, `@univerjs-pro/*`, `libsql`, `ws`). Требует Node ≥24. Офисный авторинг/верификация (headless Chromium).
- **Прочее**: `ffmpeg/`, `models/`, `resources/`, `runtime/`, `locales/`, `db/`, `cache/`, `logs/`, `data/` — данные/кэши/базы/локализации.

## Запуск / проверка

- Основной: `npm start` (или `electron .`) из корня проекта. На Windows — `Bait.exe`.
- Engine (отдельно): `engine\llama-server.exe` (сервер), `engine\llama.exe` (офлайн), `engine\llama-connect.exe` (сетевой клиент).
- Voice: `voice-runtime\python.exe` + скрипты из `voice-runtime\Scripts\` (`vosk-transcriber.exe`, `torchrun.exe`).
- Univer: `node univer/univer-cli/dist/bin.js` (или `npx univer`).

## Правило работы с правками

1. **Перед любыми правками** — остановить запущенный процесс проекта (Electron/Bait, `llama-server.exe`, `python.exe`/`vosk-transcriber.exe`, `node`-процессы Univer). Проверить, что портов/процессов не осталось.
2. Внести изменения.
3. **Сразу после изменений** — запустить проверку: `npm start` (или целевой компонент) и убедиться, что стартует без ошибок; для engine — `llama-server.exe` отвечает; для voice — `python.exe` отрабатывает скрипт; для univer — `node dist/bin.js --help`.
4. **При успехе** — `git add -A`, `git commit -m "<что изменено>"`, `git push`.
   - Если репозиторий отсутствует (сейчас — не git), сначала `git init`, задать `user.name`/`user.email`, затем add/commit/push.

Ничего не менять в `engine/`, `voice-runtime/`, `univer/` без явной необходимости — это поставляемые бинарные/модельные артефакты.
