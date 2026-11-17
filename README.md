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
- **А4. Дистрибутив и установщик** — `dist\Bait` (2733 МБ) + `dist\Bait-Setup-0.1.0.exe` (683 МБ):
  x64-only, Windows 10+, установка per-user в `%LOCALAPPDATA%\Bait`, ярлыки, деинсталлятор.
  Модель качается при первом запуске с прогресс-баром (докачка поддержана).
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

Собранная версия: `dist\Bait\Bait.exe`. Установщик: `dist\Bait-Setup-0.1.0.exe`.
Пересборка: `powershell -File tools\pack.ps1`, затем
`"C:\Users\Bite\AppData\Local\Programs\Inno Setup 6\ISCC.exe" installer\bait.iss`.

Требуется: Windows x64, NVIDIA (для GPU; без неё движок пойдёт на CPU), запущенный `llama-server`
поднимается сам. Порт выбирается автоматически (11435 / 11445 / 11455 …), прокси — 11436 / 11446 …

## Структура

```
launcher\config.js    пути, порты, флаги движка, modelUrl
launcher\engine.js    менеджер процессов (порт, health, прогрев, прокси, taskkill)
launcher\agent.js     свой агентный цикл: SSE-стриминг + вызовы инструментов
launcher\download.js  скачивание модели с докачкой и прогрессом
launcher\tools\       инструменты (обычные функции Node), univer.js — Excel/Word/чтение
launcher\main.js      Electron: окно, IPC, состояние, перезапуск, ensureModel()
launcher\ui\          окно чата (CSP: только внешний app.js!)
launcher\voice\       bait-stt.py (Vosk-сервис), speak.ps1 (SAPI), silero_speak.py (нейроголос), play.ps1
voice-runtime\        автономный Python + vosk + модель small-ru + torch и Silero (904 МБ, в git не кладём)
univer\univer-cli\    офисный движок для xlsx/docx (410 МБ, кладётся при сборке из ~\Programs\node)
engine\               llama-server.exe + dll (в git не кладём)
models\               qwen3-1.7b-q4km.gguf (в git не кладём, качается при первом запуске)
app\proxy.mjs         прокси, режим BAIT_ENGINE=llamacpp
installer\bait.iss    Inno Setup (x64, per-user в %LOCALAPPDATA%\Bait)
tools\pack.ps1        сборка dist\Bait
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

Отчёты: `A1-REPORT.md`, `A2-REPORT.md`, `A3-REPORT.md`, `A3.1-REPORT.md`, `A3.2-REPORT.md`,
`A3.3-REPORT.md`, `A3.4-REPORT.md`, `A4-REPORT.md`. План целиком — в
`Documents\Проект по умолчанию\PLAN-A.md`.
