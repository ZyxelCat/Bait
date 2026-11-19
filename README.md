# Байт — отдельное приложение (план А)

Локальный ассистент, который живёт как обычная программа для Windows x64:
один exe запускает движок, прокси и своё окно с чатом.

## Что уже работает

- **А1. Движок без Ollama** — `llama.cpp` b12376 (CUDA 12.4) + `Qwen3-1.7B-Q4_K_M.gguf`.
  Tool-calls проверены: 4/4 напрямую и через прокси. Генерация ~67 ток/с на GTX 1650 Ti.
- **А2. Лаунчер** — `Bait.exe` (Electron): свободный порт → спавн движка → `/health` → прогрев →
  прокси → окно. Автоперезапуск до 3 раз, чистый выход без висящих процессов.
- **А3. Чат** — своё окно: стриминг ответа, вызовы инструментов, «Новый чат», «Стоп».
  Инструменты: `get_time`, `bite_search` (память), `crypto_prices`, `crypto_news`,
  `univer_sheet` / `univer_doc` / `univer_read` (Excel, Word, чтение таблиц).
- **А4. Дистрибутив и установщик** — `dist\Bait` (2733 МБ), x64-only, Windows 10+,
  установка per-user в `%LOCALAPPDATA%\Bait`, ярлыки, деинсталлятор.
  Модель качается при первом запуске с прогресс-баром (докачка поддержана).
- **Три версии дистрибутива** — из одного `installer\bait.iss` через `/DFlavor=base|full`:
  `Bait-Base-Internet-Setup-0.1.0.exe` (только «скелет», движок/голос/офис/модель
  докачиваются при первом запуске), `Bait-Full-Offline-Setup-0.1.0.exe` (1718 МБ,
  всё внутри), `Bait-Portable-Offline-0.1.0.zip` (2297 МБ, папка без установки).
- **Докачка компонентов (Base)** — `launcher/components.json` + `launcher/components.js`.
  Движок выбирается сам: есть NVIDIA → CUDA (≈678 МБ), нет → CPU (≈24 МБ). Затем
  модель (≈1 ГБ), затем фоном голос (≈262 МБ) и офис (≈100 МБ) — чат уже работает.
  Каждый архив: докачка с места обрыва, проверка sha256, распаковка `tar.exe`
  из System32, кэш в `%LOCALAPPDATA%\Bait\cache`. Источники: сначала официальные
  (python.org, alphacephei, GitHub llama.cpp), затем наша копия в
  `ZyxelCat/Bite-Appdistrib-rezerv-downloads`.
- **А3.5. Окно и беседы** — таблицы markdown в ответах; память бесед
  (`data\bait-sessions.json`, кнопка «История», восстановление последней беседы);
  размер/позиция окна (`data\window.json`); горячие клавиши Ctrl+M (микрофон),
  Ctrl+L (ввод), Ctrl+H (история). Установка поверх сохраняет настройки, беседы и модель.
- **Мелочи окна** — поиск по беседам (по заголовку и тексту, со сниппетом), экспорт беседы
  в markdown, кнопка «копировать» у каждого ответа, размер текста A−/A+ (сохраняется
  в `data\settings.json` как `fontSize`).
- **Цветовые темы** — в ⚙ выбор «Цветовая гамма» из 10 вариантов (ночная синяя,
  графит, чёрная OLED, тёмно-зелёная, тёмно-фиолетовая, кофейная, светлая,
  светлая тёплая, светлая голубая, высокий контраст). Все цвета окна — CSS-переменные
  в `launcher/ui/index.html` (`body[data-theme="…"]`), выбор хранится в
  `settings.json` как `theme`. Кнопка «Логи» убрана из шапки — теперь она в ⚙.
- **Обновления** — раздел в ⚙: текущая версия, источник `update.json`, «Проверить обновления»,
  «Скачать». Формат ленты: `{ "version": "0.2.0", "url": "https://…/Setup.exe", "notes": "…" }`
  (можно указать локальный путь к json). Установка новой версии поверх сохраняет данные.
- **Подпись** — `tools\sign.ps1` создаёт самоподписанный сертификат, подписывает
  `Bait.exe` и установщики, кладёт публичный `.cer` в `dist\bait-dev-cert.cer`.
  Полное снятие предупреждений SmartScreen требует платного OV/EV-сертификата.
- **А5. Чистая машина** — системные утилиты по полному пути (урезанный PATH не ломает
  голос), кириллица в пути установки: Vosk и Silero работают через ASCII-кэш
  `%LOCALAPPDATA%\Bait\runtime\`.
- **А3.1. Голос** — кнопка «Голос» (Vosk-сервис `launcher/voice/bait-stt.py`) и озвучка ответов
  системным голосом Windows (`launcher/voice/speak.ps1`, переключатель в шапке). Автономно:
  `voice-runtime\` (Python 3.11 embeddable + vosk + sounddevice + модель small-ru) в установщике.
- **А3.4. Выбор голоса и нейроголос** — кнопка ⚙ в шапке: список голосов (4 нейроголоса Silero
  «Евгений/Айдар/Бая/Ксения» + системные SAPI), ползунок скорости, «Проверить». Нейроголос работает
  сервисом (`launcher/voice/silero_speak.py --serve`), цифры/время/проценты/даты перед озвучкой
  переводятся в слова (`numbersToWords` в `launcher/voice.js`) — Silero цифры не читает.
- **А3.3. Окно по-человечески** — ответы рисуются как markdown (заголовки, списки, жирный,
  блоки кода с подсветкой JS/Python), у каждого ответа кнопка «▶ прослушать», ссылки
  открываются в браузере. Без внешних библиотек (CSP разрешает только свои скрипты).

## Как запустить

```
cd C:\BaitDev
npm start
```
или напрямую: `node_modules\electron\dist\electron.exe .`

Собранная версия: `dist\Bait\Bait.exe`.

**Пересборка после правок — двойной клик по `build.bat` в корне проекта.** Откроется меню:
проверка кода, Base-установщик, Base + Full, всё с portable, только подписи. Скрипт сам
проверяет синтаксис, закрывает запущенные копии Байта, прогоняет шаги в правильном порядке
и пишет лог в `logs\build-<дата>.txt`. Без аргументов (из консоли) — то же меню.

```
build.bat check    # только проверка синтаксиса
build.bat base     # Base-установщик (≈5 мин)
build.bat full     # Base + Full (≈35 мин)
build.bat all      # всё, включая portable (≈50 мин)
build.bat sign     # только подписи
build.bat summary  # только итог: размеры файлов и статус подписей
```

Внутри — те же шаги, что и вручную:

```
powershell -File tools\pack.ps1
powershell -File tools\sign.ps1                       # подпись Bait.exe (до установщиков)
powershell -File tools\make-installers.ps1            # базовая + полная офлайн
powershell -File tools\make-installers.ps1 -BaseOnly
powershell -File tools\make-installers.ps1 -FullOnly
powershell -File tools\sign.ps1                       # подпись установщиков
powershell -File tools\make-portable.ps1              # папка + zip
```

Требуется: Windows x64, NVIDIA (для GPU; без неё движок пойдёт на CPU), запущенный `llama-server`
поднимается сам. Порт выбирается автоматически (11435 / 11445 / 11455 …), прокси — 11436 / 11446 …

## Структура

```
launcher\config.js    пути, порты, флаги движка, modelUrl
launcher\engine.js    менеджер процессов (порт, health, прогрев, прокси, taskkill)
launcher\agent.js     свой агентный цикл: SSE-стриминг + вызовы инструментов
launcher\download.js  скачивание модели с докачкой и прогрессом
launcher\tools\       инструменты (обычные функции Node), univer.js — Excel/Word/чтение
launcher\main.js      Electron: окно, IPC, состояние, перезапуск, ensureModel(), беседы
launcher\sessions.js  память бесед: create/history/visible/noteUser/open/remove/list
launcher\ui\          окно чата (CSP: только внешний app.js!)
launcher\voice\       bait-stt.py (Vosk-сервис), speak.ps1 (SAPI), silero_speak.py (нейроголос), play.ps1
voice-runtime\        автономный Python + vosk + модель small-ru + torch и Silero (904 МБ, в git не кладём)
univer\univer-cli\    офисный движок для xlsx/docx (410 МБ, кладётся при сборке из ~\Programs\node)
engine\               llama-server.exe + dll (в git не кладём)
models\               qwen3-1.7b-q4km.gguf (в git не кладём, качается при первом запуске)
app\proxy.mjs         прокси, режим BAIT_ENGINE=llamacpp
installer\bait.iss    Inno Setup (x64, per-user в %LOCALAPPDATA%\Bait), /DFlavor=base|full
tools\build.js       пересборка дистрибутивов (меню; запускается из build.bat)
tools\export_session.py  выгрузка сессии opencode в txt (переписка + код файлов)
tools\pack.ps1        сборка dist\Bait
tools\make-installers.ps1  установщики: базовая и полная офлайн
tools\make-portable.ps1    портативная папка + zip
tools\sign.ps1         самоподписанный сертификат и подпись exe
tools\                тесты: e2e-chat.mjs, cdp-ask.mjs, cdp-state.mjs, cdp-eval.mjs, cdp-shot.mjs
```

## Проверка без «на глаз»

```
node launcher\selftest.js        # движок + прокси + запрос
node launcher\agent-selftest.js  # агентный цикл: время, крипта, память
node node_modules\electron\dist\electron.exe . --remote-debugging-port=9223
node tools\e2e-chat.mjs          # пишет в окно, читает ответ, жмёт «Выход»
```

## Известные грабли

- `-fa` у llama.cpp требует значение (`-fa on`), иначе сервер молча выходит.
- CSP `default-src 'self'` в Electron блокирует инлайновые скрипты — окно рисуется, но не живёт.
- Второй HTTP-запрос через пул сокетов давал `socket hang up` — в `agent.js` стоит `agent: false`.
- Не редактировать UTF-8 файлы через PowerShell `Get-Content`/`Set-Content` (двойное кодирование).
- Health движка надо ждать до 180 с (холодный кэш), иначе лаунчер убивает ещё живую загрузку.
- `Start-Process -WindowStyle Hidden` прячет и окно Electron — для проверок запускать без флага.
- `spawn("powershell")` падает с ENOENT при урезанном PATH — системные утилиты только полным путём.
- Vosk и Silero не читают путь с кириллицей — модель копируется в ASCII-кэш `%LOCALAPPDATA%\Bait\runtime`.
- `pack.ps1` и другие `.ps1` сборки — только ASCII: PS 5.1 ломает кириллицу без BOM.
- Inno `/DIR=` через `Start-Process -ArgumentList` даёт exit 3 — запускать через `cmd /c`.

Отчёты: `A1-REPORT.md`, `A2-REPORT.md`, `A3-REPORT.md`, `A3.1-REPORT.md`, `A3.2-REPORT.md`,
`A3.3-REPORT.md`, `A3.4-REPORT.md`, `A3.5-REPORT.md`, `A4-REPORT.md`, `A5-REPORT.md`. План целиком — в
`Documents\Проект по умолчанию\PLAN-A.md`.
