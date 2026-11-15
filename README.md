# Байт — отдельное приложение (план А)

Локальный ассистент, который живёт как обычная программа для Windows x64:
один exe запускает движок, прокси и своё окно с чатом.

## Что уже работает

- **А1. Движок без Ollama** — `llama.cpp` b12376 (CUDA 12.4) + `Qwen3-1.7B-Q4_K_M.gguf`.
  Tool-calls проверены: 4/4 напрямую и через прокси. Генерация ~67 ток/с на GTX 1650 Ti.
- **А2. Лаунчер** — `Bait.exe` (Electron): свободный порт → спавн движка → `/health` → прогрев →
  прокси → окно. Автоперезапуск до 3 раз, чистый выход без висящих процессов.
- **А3. Чат** — своё окно: стриминг ответа, вызовы инструментов, «Новый чат», «Стоп».
  Инструменты: `get_time`, `bite_search` (память), `crypto_prices`, `crypto_news`.

## Как запустить

```
cd C:\BaitDev
npm start
```
или напрямую: `node_modules\electron\dist\electron.exe .`

Требуется: Windows x64, NVIDIA (для GPU; без неё движок пойдёт на CPU), запущенный `llama-server`
поднимается сам. Порт выбирается автоматически (11435 / 11445 / 11455 …), прокси — 11436 / 11446 …

## Структура

```
launcher\config.js    пути, порты, флаги движка
launcher\engine.js    менеджер процессов (порт, health, прогрев, прокси, taskkill)
launcher\agent.js     свой агентный цикл: SSE-стриминг + вызовы инструментов
launcher\tools\       инструменты (обычные функции Node)
launcher\main.js      Electron: окно, IPC, состояние, перезапуск
launcher\ui\          окно чата (CSP: только внешний app.js!)
engine\               llama-server.exe + dll (в git не кладём)
models\               qwen3-1.7b-q4km.gguf (в git не кладём)
app\proxy.mjs         прокси, режим BAIT_ENGINE=llamacpp
tools\                тесты: a1-test*, e2e*.mjs, cdp-*.mjs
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

Отчёты: `A1-REPORT.md`, `A2-REPORT.md`. План целиком — в `Documents\Проект по умолчанию\PLAN-A.md`.
