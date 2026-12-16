# 15. Байт как отдельное приложение (план А)

Репозитория нет, рабочая папка **`C:\BaitDev`** (ASCII-путь специально). Модель в `~/.config/opencode` при этом НЕ меняется — разработка приложения идёт отдельно.

## Решение (14.11.2026)
Байт должен ставить себя одним `BaitSetup.exe` и работать без Ollama и без видимого opencode. Идём по «плану А»: свой exe-лаунчер + установщик, внутри — llama.cpp вместо Ollama, opencode пока остаётся движком агента. Потом постепенно вынимаем куски в «план Б» (свой агентный цикл).
План: `C:\Users\Bite\Documents\Проект по умолчанию\PLAN-A.md`. Отчёт по А1: `C:\BaitDev\A1-REPORT.md`.

## А1 — сделано (14.11.2026)
- Движок: llama.cpp **b12376**, сборка `cuda-12.4-x64` + `cudart` (вместе 678 МБ архивов, на диске 1,3 ГБ).
- Модель: **Qwen3-1.7B-Q4_K_M.gguf**, 1056,1 МБ (Hugging Face, `unsloth/Qwen3-1.7B-GGUF`). Модель из Ollama тоже GGUF, но без jinja-шаблона в метаданных — брать с HF.
- Рабочие флаги:
  `llama-server -m ...gguf --host 127.0.0.1 --port 11435 -c 16384 -ngl 99 -fa on --jinja --parallel 1 --no-webui --alias qwen3-1.7b -t 6`
- Проверено: tool-calls **4/4** напрямую и **4/4** через прокси (режим `BAIT_ENGINE=llamacpp` в копии прокси `C:\BaitDev\app\proxy.mjs`), продолжение после `role: tool` работает.
- Скорость на GTX 1650 Ti 4 ГБ: промпт 412 ток/с, генерация 67 ток/с (Ollama на своей квантовке: 380 и 22), ответ с инструментом 1,2–2,8 с после прогрева.

## А2 — сделано (14.11.2026)
`C:\BaitDev\launcher\` — Electron-лаунчер: `main.js` (один экземпляр, окно, IPC, автоперезапуск до 3 раз), `engine.js` (свободный порт → спавн → `/health` 180 с → прогрев → прокси → `taskkill /T`), `ui\` (окно статуса), `selftest.js`, `tools\cdp-*.mjs` и `tools\e2e.mjs` для проверки окна через DevTools.
Проверено: старт 2–4 с (тёплая), порты уезжают на 11445/11446 при занятых Ollama-портах, инструмент через прокси 2,4 с, «Перезапустить» и «Выход» не оставляют процессов. Отчёт: `C:\BaitDev\A2-REPORT.md`.

## А3 — сделано (15.11.2026)
Своё окно чата без opencode: `launcher/agent.js` (свой агентный цикл, SSE-стриминг, до 3 шагов, AbortController) + `launcher/tools/index.js` (`get_time`, `bite_search`, `crypto_prices`, `crypto_news`) + окно `launcher/ui/` (сообщения, плашки инструментов, «Новый чат», «Стоп», «Голос»-заглушка).
Проверено: 3/3 агентных вопроса без окна, 2/2 в окне (5–6 с с инструментом), «Новый чат» чистит, «Выход» не оставляет процессов. Скриншот: `C:\BaitDev\logs\chat.png`. Отчёт: `C:\BaitDev\A3-REPORT.md`.

## Ловушки (проверено на живой машине)
1. **`socket hang up` на втором шаге агентного цикла**: Node переиспользует keep-alive сокет, который прокси уже закрыл → в `agent.js` у `http.request` стоит `agent: false`.
2. **`Start-Process -WindowStyle Hidden` прячет окно Electron** (CDP отвечает, окна нет, `MainWindowTitle` пустой) — запускать для проверок без этого флага.
3. **CSP `default-src 'self'` убивает инлайновый `<script>` в Electron** — окно рисуется, но не обновляется, ошибок не видно. Только внешний `app.js` + `script-src 'self'`, проверять через CDP.
4. **npm 11.19 не выполняет postinstall**: electron ставится без бинарника → `npm install-scripts approve electron` + `npm rebuild electron`.
5. **Под Electron `process.execPath` = electron.exe** → прокси запускать с `ELECTRON_RUN_AS_NODE=1`.
6. Не править UTF-8 файлы `Get-Content`/`Set-Content` (PS 5.1 дважды кодирует: «Р‘Р°Р№С‚» в окне). `>` в PS пишет UTF-16 — логи через `Out-File -Encoding utf8`.
7. **`-fa` без значения = тихая смерть**: нужен `-fa on|off|auto`, иначе сервер печатает usage и выходит, порт молчит.
8. Проверять готовность только через `GET /health` (`/props` нет 404), а не через «процесс жив».
9. **Cold start 47 с**, первый запрос после health ещё ~40 с (компиляция CUDA-графов) → в лаунчере health-timeout 180 с и фоновый прогрев.
10. Порт 11435 занят Ollama → сервер не поднимается молча. Сначала проверка занятости, потом спавн.
11. stdout/stderr llama-server буферизуется при редиректе в файл.

## А4 — дистрибутив и установщик (16.11.2026)
Скачивание модели при первом запуске (`launcher/download.js`, докачка `.part` + прогресс), прогресс-бар в окне, `ensureModel()` в `main.js`. Сборка: `tools/pack.ps1` → `dist\Bait` (1744 МБ), `installer/bait.iss` → `dist\Bait-Setup-0.1.0.exe` (508 МБ): x64-only, Win10+, per-user в `%LOCALAPPDATA%\Bait`, ярлыки, автозапуск (опция), деинсталлятор, проверки ОЗУ/места.
В собранном виде `config.js` берёт корень от папки `Bait.exe` (не `electron.exe`), данные — `{корень}\data`, прокси — `{корень}\app\proxy.mjs` (НЕ в `resources\app\app`). Inno 6 читает `.iss` UTF-8 без BOM нормально.
Проверено: скачивание 1056 МБ (10,4 МБ/с), портативная сборка, установка/запуск/удаление (`C:\BaitTest`), e2e 2/2. Отчёт: `C:\BaitDev\A4-REPORT.md`.

## Ловушки А4
12. **health-таймаут в `engine.js` был 60 с** вместо `config.healthTimeoutMs` (180000) — на холодном кэше движок убивали на середине загрузки («движок не ответил на /health»). Держать 180 с.
13. **`ROOT` в упаковке** определять по имени exe: `electron.exe` — разработка, `Bait.exe` — папка программы. Иначе прокси/движок/модель ищутся не там.
14. **Hardlink модели** для тестов: `cmd /c mklink /H`, удаление ссылки не удаляет оригинал (проверено деинсталлятором).

## А3.2 — офисные инструменты в своём окне (17.11.2026)
`launcher/tools/univer.js` — порт `plugins/bite-tools/univer.ts` на обычный Node: `univer_sheet`, `univer_doc`, `univer_read` (Excel, Word, чтение xlsx/csv) через **univer-cli 0.6.0**. Запуск: `spawn(process.execPath, [bin.js, ...], {env ELECTRON_RUN_AS_NODE=1})` — так работает и в разработке, и в собранной копии. Пути: `config.univerCli` (разработка — `~\Programs\node\node_modules\univer-cli\dist\bin.js`, поставка — `{корень}\univer\univer-cli\dist\bin.js`), файлы — `~\Documents\Office`, рабочие копии — `%LOCALAPPDATA%\univer-work`.
Сборка: `pack.ps1` копирует univer-cli (`dist\Bait` 2155 МБ), `bait.iss` ставит `{app}\univer`, удаляет при деинсталляции, требует 6 ГБ. Установщик **566 МБ**.
Проверено: оба node (обычный и ELECTRON_RUN_AS_NODE), окно разработки (таблица/документ/чтение), установленная копия `C:\BaitTest` (xlsx + верное чтение + docx с заголовком), деинсталляция чистая, прод 200/200. Отчёт: `C:\BaitDev\A3.2-REPORT.md`.

## Ловушки офиса
19. **`spawnSync` в главном процессе Electron вешает окно** — univer работает 3–10 с, только `spawn` + Promise (таймаут 240 с).
20. **univer-cli не в git**: 410 МБ / 12 193 файла, берётся из `~\Programs\node\node_modules\univer-cli`; сжимается в установщике до +58 МБ.
21. **1.7b придумывает имя файла**, если в запросе не сказано «с именем …»; и пересказывает ответ инструмента своими словами (это нормально, файл создан верно — проверять сам файл, например распаковав docx и посмотрев `word/document.xml`).
22. **`%LOCALAPPDATA%\univer-work` остаётся после удаления** — общий кэш с офисным инструментом opencode, чистится сам через 14 дней (не тащим в деинсталлятор).
23. PDF модель больше не добавляет сама: в схеме написано «только если пользователь прямо просит PDF».

## А3.1 — голос в своём окне (16.11.2026)
`launcher/voice/bait-stt.py` (Vosk) + `launcher/voice.js` (сервис + SAPI-озвучка) + `speak.ps1`. Кнопка «Голос» = запись до паузы 1,5 с, текст уходит в чат; переключатель «Озвучка» читает ответы (настройка в `data\settings.json`).
Проверено: **живая речь пользователя 16.11.2026 — «Который час?» распознано верно, ответ прочитан голосом**; тишина → 7,5 с → без ошибок; озвучка «говорю…»; e2e 2/2; установщик пересобран. Отчёт: `C:\BaitDev\A3.1-REPORT.md`.

## Ловушки голоса
15. **Vosk-модель ru-0.22 (2,5 ГБ) грузится ~58 с** — грузить ОДИН раз сервисом (`--serve`), иначе каждое нажатие кнопки ждёт минуту.
16. **После записи Python висит ~60 с** на закрытии звукового потока Realtek (`stt.py` из opencode тоже). В своём `bait-stt.py` — `os._exit(0)` после вывода JSON и чтение результата по файлу/строке, а не по выходу процесса.
17. Модель отвечает иероглифами/латиницей — в системный промпт добавлено «только русскими буквами, без иероглифов» (помогает).
18. **Голос автономен в установщике**: `voice-runtime\` (Python 3.11 embeddable + vosk + sounddevice + модель small-ru 87 МБ, 188 МБ) рядом с Bait.exe. Модель грузится 0,6 с (большая — 58 с). `py` требует флаг `-3`, `python.exe` — нет; `-B` чтобы не было `__pycache__` (иначе остаётся после удаления).

## А3.3 — окно по-человечески (17.11.2026)
`launcher/ui/app.js`: свой markdown (`mdRender` — заголовки, списки, **жирный**, `код`, блоки ```lang, ссылки), подсветка кода (`hlCode` — строки/комментарии/числа/ключевые слова JS/Python), кнопка **«▶ прослушать»** под каждым ответом (`voiceSpeak` + `plainForSpeech`), ссылки уходят в браузер через IPC `bait:open-url` → `shell.openExternal`. Тесты окна: `tools/cdp-eval.mjs` (выражение или `@файл.js`), `tools/cdp-shot.mjs` (png). Отчёт: `C:\BaitDev\A3.3-REPORT.md`.
Ловушки: CSP запрещает внешние скрипты — только свой код; в `innerHTML` сначала `esc()`; без `preventDefault` ссылка уводит окно; кнопке нужен `display:block`; у `.msg.bot` `white-space: normal` вместо `pre-wrap`.

## А3.4 — выбор голоса и нейроголос Silero (17.11.2026)
Панель **⚙ «Голос озвучки»** в шапке: список (4 нейро `silero:eugene/aidar/baya/kseniya` + SAPI из `launcher/voice/voices.ps1`), ползунок скорости −10…10 (для нейро заблокирован с пояснением), «Проверить». Выбор пишется в `data\settings.json` (`voiceName`, `voiceRate`). IPC `bait:voices` → `voice.voiceChoices()`.
Нейроголос = второй движок: `voice-runtime\` (Python 3.11 + torch 2.15.0+cpu, numpy, omegaconf, PyYAML; 904 МБ), модель `voice-runtime\silero\hub\src\silero\model\v4_ru.pt` (38 МБ, копия кэша torch.hub, сеть не нужна). `launcher/voice/silero_speak.py` — разовый режим и `--serve` (JSON по строкам, `{"ready":true}` при старте). `voice.js`: `startSilero/sileroSay/speakSilero/playWav`, сервис живёт между фразами (1-й раз 8–14 с, потом ~1 с), `stop()` шлёт `{"quit":true}` и через 1,5 с kill; «Стоп» = `speakGen` + набор процессов.
**Silero не читает цифры** («63000» = 0,68 с, «12:34» = пустой wav) — перед синтезом `numbersToWords()` в `voice.js`: числа с окончаниями, время, проценты, даты (`12.11.2026`), валюты (`$`, `€`, `₽`, `£`, `¥`), дроби и минус. Для SAPI цифры не трогаем.
Отчёт: `C:\BaitDev\A3.4-REPORT.md`. Размеры: `voice-runtime` 904 МБ, `dist\Bait` 2733 МБ, setup 683 МБ.
Ловушки: torch требует numpy+omegaconf+PyYAML отдельно; `[UninstallDelete]` должен включать `{app}\data`, иначе `settings.json` переживает удаление; в PowerShell двойные кавычки съедают `$63000` — тесты чисел гонять `.js`-файлом; порядок в `numbersToWords` важен (сначала разряды, потом числа), иначе «63000» превращается в «630».

## А3.5 — таблицы, беседы, обновление, три дистрибутива (18.11.2026)
- **Таблицы markdown**: `splitRow`/`isTableSep` в `ui/app.js`, стили `th/td`.
- **Память бесед**: `launcher/sessions.js` + `data\bait-sessions.json` (в dev `~/.config/opencode/bait-sessions.json`), IPC `bait:sessions-list|sessions-current|session-open|session-delete`, кнопка «История», при старте открывается последняя беседа. Дубль user-сообщения лечится `noteUser` вместо `add`+`history.push`.
- **Окно**: размер/позиция в `data\window.json` (`getNormalBounds`, сохранение через 800 мс), Ctrl+M микрофон, Ctrl+L ввод, Ctrl+H история.
- **Обновление поверх** сохраняет `settings.json`, `bait-sessions.json`, `models\*.gguf` (проверено).
- **Три версии** из `installer\bait.iss` через `/DFlavor=base|full`: `Bait-Base-Internet-Setup-0.1.0.exe` 683 МБ, `Bait-Full-Offline-Setup-0.1.0.exe` 1718 МБ (модель 1056 МБ внутри), `Bait-Portable-Offline-0.1.0.zip` 2297 МБ (папка 3789 МБ, данные рядом).
- Сборка: `tools\pack.ps1` → `tools\make-installers.ps1 [-BaseOnly|-FullOnly]` → `tools\make-portable.ps1`.
- Отчёты: `C:\BaitDev\A3.5-REPORT.md`, `A5-REPORT.md`.
- Ловушки: `.ps1` сборки — только ASCII (кириллица без BOM ломает PS 5.1); Inno `/DIR=` через `cmd /c`, а не `Start-Process -ArgumentList` (exit 3).

## А5 — чистая машина (18.11.2026)
- `spawn("powershell")` падал с ENOENT при урезанном PATH → `PS_EXE`/`TASKKILL` от `%SystemRoot%\System32` в `voice.js`/`engine.js`, у всех спавнов обработчик `error`.
- Vosk (`MODEL_LOAD_ERROR: Failed to create a model`) и Silero не читают кириллический путь → `ensure_ascii_dir()` в `bait-stt.py`/`silero_speak.py`: копия в `%LOCALAPPDATA%\Bait\runtime\vosk-model|silero-hub` с `.ready`.
- Второй «Проверить» залипал в «говорю…» → перед новой озвучкой `speak_end` + `voice.stopSpeak()`.

## А6 — мелочи окна, подпись, автообновление (18.11.2026)
- **Поиск бесед**: `sessions.search(q)` (заголовок + текст, сниппет), IPC `bait:sessions-search`, поле в панели «История».
- **Экспорт беседы**: `sessions.toMarkdown`, IPC `bait:session-export` (диалог сохранения), кнопка «Экспорт».
- **Копировать ответ**: `bait:clipboard-write` (Electron `clipboard`), кнопки под ответом: прослушать + копировать.
- **Размер текста**: `fontSize` в `settings.json`, A−/A+ в ⚙, 11–22 px.
- **Подпись**: `tools/sign.ps1` — самоподписанный сертификат `CN=zyxcat, O=Bait Dev`, подпись `Bait.exe` + установщиков + portable, `.cer` в `dist`. Статус `UnknownError` = корень не доверен (норма для самоподписи). signtool нет, подпись через `Set-AuthenticodeSignature` SHA256.
- **Автообновление**: `settings.updateFeed` (http или локальный путь к update.json `{version,url,notes}`), IPC `bait:update-check|update-version|update-open`, раздел в ⚙. «Скачать» открывает ссылку в браузере, установка поверх сохраняет данные.
- **Порядок сборки**: pack → sign → make-installers → sign → make-portable → sign (подпись после каждой пересборки, pack перезаписывает exe).
- Отчёт `C:\BaitDev\A6-REPORT.md`.

## А7 — Base как «скелет» с докачкой (19.11.2026)
- **Манифест**: `launcher/components.json` — 8 частей + 4 компонента (`engine-cuda` 678 МБ, `engine-cpu` 24 МБ, `voice` 262 МБ, `univer` 100 МБ). Часть = zip: `file, size, sha256, dest, urls[]` (+`write` для `python311._pth`, `rename` для Vosk-модели → `model`).
- **Загрузчик**: `launcher/components.js` — докачка с Range, перебор URL (официальный → GitHub-резерв), проверка sha256, распаковка `C:\Windows\System32\tar.exe`, кэш `%LOCALAPPDATA%\Bait\cache`, маркеры `.bait-<id>`, `pickEngine()` по `nvidia-smi -L`.
- **Резерв**: репозиторий `ZyxelCat/Bite-Appdistrib-rezerv-downloads`, релизы `components-b12376` (8 архивов) и `model-qwen3-1.7b` (`qwen3-1.7b-q4km.gguf` 1056 МБ). ЛОВУШКА: GitHub не создаёт релиз в пустом репозитории (HTTP 422) — нужен первый коммит (README).
- **Ловушка gh**: из папки без git-remote обязателен `--repo ZyxelCat/...`; `gh release view <tag> --repo X` не принимает второй позиционный аргумент — `--jq` в PowerShell ломается, проще `--json assets` в файл и `ConvertFrom-Json`.
- **Запуск**: `boot()` качает движок → модель (`config.modelUrls`: HuggingFace → GitHub) → старт движка/прокси → «готов» → ФОНОМ голос и офис (полоска «докачиваю голос N%»), затем `voice.startServer`.
- **Ловушка**: `config.pythonExe`/`sttModel` были вычислены при старте — пока Python не скачан, путь залипал на системном `py`. Сделаны геттерами.
- **Установщик**: `engine`, `voice-runtime`, `univer`, модель — только при `/DFlavor=full`; Base без них, `NeedDiskMb` 5 ГБ.
- **Проверено**: скелет в `C:\BaitTest2` — движок скачался и распаковался, модель не качалась повторно, голос/офис докачались фоном, чат/микрофон/Excel работают; `tools/test-fallback.js` — битый первый URL → второй источник.
- Отчёт `C:\BaitDev\A7-REPORT.md`.

## А8 — цветовые темы и «Логи» в настройках (19.11.2026)
- В ⚙ появился выбор «Цветовая гамма» — 10 тем: `night` (по умолчанию), `graphite`, `black`, `forest`, `violet`, `coffee`, `light`, `cream`, `sky`, `contrast`.
- Все цвета окна переведены на CSS-переменные: `:root` + `body[data-theme="X"]` в `launcher/ui/index.html`. Список тем и применение — в `launcher/ui/app.js` (`THEMES`, `applyTheme`), выбор хранится в `settings.json` как `theme` (main.js валидирует: только буквы).
- Ловушка: `#send` был с жёстким белым текстом — на жёлтом акценте темы `contrast` не читался. Добавлена переменная `--on-accent`.
- Кнопка «Логи» убрана из шапки, теперь в ⚙ («Открыть логи»).
- В dev-режиме компоненты больше не докачиваются в папку проекта (`config.packaged || BAIT_COMPONENTS=1`), иначе `univer` и маркеры `.bait-*` появлялись в `C:\BaitDev`.

## Структура (план)
```
Bait.exe (Electron) → llama-server :11435 → proxy.mjs :11436 → opencode serve :4096 → своё окно
Program Files\Bait\  engine, opencode, node, resources
%LOCALAPPDATA%\Bait\ data (память), db, voice, logs
models\              пустая, модель качается при первом запуске
```
Установщик — Inno Setup 6, x64-only (32-битных сборок llama.cpp нет), модель НЕ в установщике.

## Следующее
Таблицы markdown, память бесед, обновление поверх, мелочи окна, три дистрибутива и А5 (чистая машина) — сделаны 18.11.2026 (А3.5). Отчёты `A3.5-REPORT.md`, `A5-REPORT.md`. Дальше — по просьбе пользователя.
