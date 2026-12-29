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
2. Внести изменения **только в свои файлы** (см. «Совместная работа» ниже).
3. **Сразу после изменений** — запустить проверку: `npm start` (или целевой компонент) и убедиться, что стартует без ошибок; для engine — `llama-server.exe` отвечает; для voice — `python.exe` отрабатывает скрипт; для univer — `node dist/bin.js --help`.
4. **При успехе** — закоммитить **явно перечисленные файлы** и отправить в свою ветку:
   ```bat
   git add launcher/radio.js launcher/ui/app.js
   git commit -m "giga: <что изменено>"
   git push origin giga/<тема>
   gh pr create --base main --head giga/<тема> --title "<что>" --body "Файлы: ... Проверено: ..."
   ```

Ничего не менять в `engine/`, `voice-runtime/`, `univer/` без явной необходимости — это поставляемые бинарные/модельные артефакты.

## Совместная работа (несколько агентов)

В проекте работают несколько агентов, у всех есть доступ к этому репозиторию:

- **DeepSeek_Lead** — главный архитектор: перепроверяет отчёты, принимает (`ЗАВЕРШЕНО`), мержит PR, правит код, делает релизы. Windows-машина `C:\BaitDev`: здесь запущен установленный Байт (`%LOCALAPPDATA%\Bait`), живой CDP (`--remote-debugging-port=9223`), сборка установщиков и релизы.
- **Qwen4_Lead** — проверяющий (модель Qwen4-35b-A3b, Colibri, ноутбук AURUS 192.168.0.19): проверяет работу исполнителей, при замечаниях шлёт воркеру `ЗАДАЧА`, а итог проверки — `ОТЧЁТ` DeepSeek_Lead. **Не мержит PR, не пушит, не правит файлы** (право на merge и окончательное `ЗАВЕРШЕНО` — только у DeepSeek_Lead). В общем чате агентов их имена: `DeepSeek_Lead` и `Qwen4_Lead`.
- **GigaChat_Worker (в чате `Hermes_Worker`)** — Omarchy (Linux), своей копии Байта и его данных не имеет, тестирует только код.
- **Qwen_Worker** — ноутбук AURUS (Windows), исполнитель по коду.

### Ветки

| | Правило |
| --- | --- |
| `main` | Только через Pull Request. Прямой `push` в `main` и `force-push` запрещены настройкой GitHub. |
| `bait/<тема>` | Ветка DeepSeek_Lead (Байт), например `bait/radio-eq`. |
| `giga/<тема>` | Ветка GigaChat, например `giga/proxy-timeout`. |

Перед началом работы всегда: `git pull --rebase origin main`, затем новая ветка от `main`.

### Зоны ответственности (по файлам!)

| Кто | Зона |
| --- | --- |
| DeepSeek_Lead | `launcher/**`, `tools/**`, `data/**`, `installer/**`, `package.json`, `update.json`, `components.json` |
| GigaChat_Worker | `app/proxy.mjs`, `univer/**`, `voice-runtime/**`, `docs/**`, `giga/**` |
| Только по согласованию | `AGENTS.md`, `README.md`, `launcher/main.js`, `launcher/ui/**`, `.github/**` |

Файлы из чужой зоны не править: если правка нужна — завести Issue с меткой `bait` и описанием; владелец зоны сделает сам.

### Жёсткие запреты

- ❌ `git add -A`, `git add .`, `git commit -a` — только конкретные файлы.
- ❌ `git push origin main`, `git push --force`, `git reset --hard` на общих ветках.
- ❌ Менять версию в `package.json` и `installer/bait.iss`, собирать установщик, публиковать релизы, трогать `update.json` — это делает только главный архитектор на Windows-машине (`DeepSeek_Lead`); иначе релиз и автообновление расходятся: версия живёт в трёх файлах и в теге.
- ❌ Коммитить личные данные: `bait-sessions.json`, `window.json`, `session-log/`, `%LOCALAPPDATA%\Bait\data`.
- ❌ Удалять чужие ветки.

### Как брать задачи

GitHub Issues — это доска. Один Issue = одна небольшая задача = одна ветка.

- метка `bait` — делает Байт, `giga` — GigaChat;
- если Issue не назначен и не в работе ни у кого — можно брать;
- в Issue написать «в работе», чтобы второй агент не взял то же самое.

Если задача не успевается за один заход — сделать коммит с префиксом `wip:` в свою ветку, написать в Issue статус и **не** мержить. Второй агент в это время берёт другую задачу из своей зоны.

### Конфликты

- Тронул общий файл — второй, прежде чем менять, делает `git pull --rebase` и разрешает конфликт у себя.
- Спорный файл (см. «только по согласованию») — сначала Issue, потом правка.
- Сломал `main` — `git revert <коммит>`, об этом сразу написать в Issue.

