# Память Байта — УКАЗАТЕЛЬ (тонкий)

Этот файл подключается к промпту целиком, поэтому он короткий. Подробности — в `memory/*.md`:
их открывай инструментом `bite-search` (`{"query":"голос микрофон"}`), а не чтением файлов наугад.
Держи длину этого файла ≤ 12000 символов, иначе qwen3-1.7b начинает бредить (проверка: `tools/check-agent-text.bat`).

## Пользователь
- Имя: **zyxcat**. Русский, «обычный человек», не технарь. Legion 5: GTX 1650 Ti 4 ГБ, CUDA, экран разбит → внешний монитор HDMI.
- ⛔ Язык ответов и рассуждений — **ТОЛЬКО русский**. Украинский ЗАПРЕЩЁН («ти/що/як/це/та/може/треба/від/для/через» и любые словоформы). Английский в thinking запрещён.
- **Имена**: облачный ассистент = **big-pickle**; локальная qwen3-1.7b = **Байт**.
- Основная модель — `ollama/qwen3-1.7b-reasoning-local` (num_ctx 24576, output 4096, timeout 240000). Не менять и не советовать менять без прямой просьбы.
- Решения пользователя и их даты — `memory/09-decisions.md`.

## Как всё устроено (в двух словах)
- Ollama на 11435; opencode смотрит в прокси **127.0.0.1:11436/v1** (`lib/ollama-tools-proxy.mjs`). Без прокси инструменты не работают.
- Плагины V2: `plugins/<имя>/index.ts`, стиль `Plugin.define({id, setup(ctx)})`; инструменты — `ctx.tool.transform(editor.add(...))`, `options:{codemode:false}`. V1-исходники в `lib/v1/` не грузятся.
- Инструменты: `bite-search`, `memory_*`, `univer-sheet` / `univer-doc` / `univer-read`, `crypto-prices` / `crypto-news`, `voice`.
- Агенты в `opencode.jsonc`: `build`, `voice`, `office`. Правка конфига/плагина → ПЕРЕЗАПУСК opencode.
- Тест без десктопа: `opencode-cli.exe run --standalone --auto --model ollama/qwen3-1.7b-reasoning-local "<запрос>"`.

## Нельзя нарушать
- opencode грузит КАЖДЫЙ `.ts` в `plugins/` как плагин: модуль без экспорт-функции валит весь каталог. Общие модули — в `lib/` или внутри папки плагина.
- SyntaxError плагина НЕ попадает в opencode.log — проверять импортом через `ELECTRON_RUN_AS_NODE=1 OpenCode.exe`.
- Пути в плагинах — только `join(homedir(), ...)`; конфиги без BOM, `.ps1` с BOM.
- Файлы плагинов/прокси не править через PowerShell `Get-Content`/`Set-Content` (PS 5.1 портит UTF-8). Только инструменты write/edit.
- `.bat` писать в cp866, иначе русский текст в консоли ломается.
- Не вызывать `py -c "..."` со сложными кавычками — писать .py файлом и запускать `py -X utf8 файл.py`.
- Уже вылечено, НЕ повторять: хук `chat.message` пишет в БД (только transform); примеры вызовов инструментов в промпте агента (1.7b копирует) — примеры живут только в прокси.

## Карта подробностей (`memory/`)
| Файл | О чём |
| --- | --- |
| `memory/00-index.md` | оглавление всех разделов |
| `memory/01-v2.md` | переустановка Windows 04.11.2026, V2-архитектура, что проверено, бэкап в GitHub |
| `memory/02-user.md` | пользователь, железо, правило языка |
| `memory/03-llm.md` | Ollama, модель, как поднять |
| `memory/04-voice-input.md` | кнопка-микрофон: сессия «Байт — голос», CDP, mic-locks, ремонт |
| `memory/05-tts.md` | озвучка: голоса, клон, мьютекс, правила `normalize()` |
| `memory/06-plugins.md` | правила плагинов, как ловить SyntaxError |
| `memory/07-crypto-news.md` | крипто-новости: восстановление ссылок, перевод, кириллица |
| `memory/08-neuro-memory.md` | нейропамять 8766, имена инструментов, дайджесты |
| `memory/09-decisions.md` | решения пользователя по датам |
| `memory/10-office.md` | Univer: Excel/Word, CLI-ловушки, агент office |
| `memory/11-extras.md` | extras: check-xlsx, extract-numbers, skill-template |
| `memory/12-checklists.md` | чек-листы: отладка, «перед словом готово», «сначала спросить» |
| `memory/13-db.md` | обслуживание `opencode.db`, чистка event, архивы |
| `memory/14-security.md` | аудит безопасности, права, порт 9222 |
| `memory/15-bait-app.md` | Байт как отдельное приложение: план А, llama.cpp вместо Ollama, установщик, ловушки запуска |

## Что сделано 14.11.2026 (приёмы из meta/astryx)
1. Память разложена: этот файл — указатель, детали в `memory/` (было 50 КБ в промпте).
2. Офисные инструменты на кривые аргументы отвечают коротким примером вызова (`FIX_SHEET`/`FIX_DOC`/`FIX_READ` в `plugins/bite-tools/univer.ts`).
3. `tools/check-agent-text.py` + `.bat`: сверяет память, прокси и конфиг с реальными файлами и инструментами (длина MEMORY.md, существование `memory/*`, примеры прокси против схем).
4. Новый инструмент `bite-search` — один поиск по памяти/настройкам вместо чтения файлов.

## Что сделано 16.11.2026 (Байт как приложение, план А)
- А1–А4 готовы: движок llama.cpp без Ollama, Electron-лаунчер, своё окно чата с инструментами, установщик Inno Setup (`C:\BaitDev\dist\Bait-Setup-0.1.0.exe`, 566 МБ; модель качается при первом запуске). Детали и ловушки — `memory/15-bait-app.md`, отчёты `A1..A4-REPORT.md` в `C:\BaitDev`.
- А3.1: голос в своём окне — кнопка «Голос» (Vosk-сервис `launcher/voice/bait-stt.py`) и озвучка ответов через Windows SAPI (`launcher/voice/speak.ps1`, переключатель в шапке). Голос автономен: `voice-runtime\`. Отчёт `A3.1-REPORT.md`.
- А3.2: офис в своём окне — `univer_sheet`, `univer_doc`, `univer_read` (`launcher\tools\univer.js`, univer-cli 0.6.0 в `{корень}\univer`). Отчёт `A3.2-REPORT.md`.
- А3.3: окно по-человечески — свой markdown + подсветка кода, кнопка «▶ прослушать» у каждого ответа, ссылки в браузере (`launcher/ui/app.js`). Отчёт `A3.3-REPORT.md`. Дальше — выбор голоса/скорости в окне, А5 (чистая машина).
- А3.4: кнопка ⚙ «Голос озвучки» (4 нейроголоса Silero + SAPI, скорость, «Проверить», сохранение в `data\settings.json`) и нейроголос «Евгений». Silero = второй движок: `voice-runtime\` (torch 904 МБ, модель `voice-runtime\silero\hub`), сервис `launcher/voice/silero_speak.py --serve`. Silero не читает цифры → `numbersToWords()` в `launcher/voice.js` (числа/время/проценты/даты/валюты словами). Отчёт `A3.4-REPORT.md`; dist 2733 МБ, setup 683 МБ. Дальше — таблицы markdown, А5 (чистая машина).

## Что сделано 18.11.2026 (А3.5 + А5)

- Таблицы markdown в ответах; память бесед (`launcher/sessions.js`, `data\bait-sessions.json`, кнопка «История», восстановление последней беседы); размер/позиция окна (`data\window.json`); Ctrl+M/L/H.
- Установка поверх сохраняет настройки, беседы, модель.
- Три дистрибутива из `installer\bait.iss` (`/DFlavor=base|full`) + `tools\make-portable.ps1`: `Bait-Base-Internet-Setup-0.1.0.exe` 683 МБ, `Bait-Full-Offline-Setup-0.1.0.exe` 1718 МБ, `Bait-Portable-Offline-0.1.0.zip` 2297 МБ (папка 3789 МБ).
- Чистая машина: `PS_EXE`/`TASKKILL` по полному пути (урезанный PATH), ASCII-кэш для Vosk/Silero при кириллице в пути (`%LOCALAPPDATA%\Bait\runtime`), `speak_end` перед новой озвучкой (кнопка не залипает).
- Отчёты `A3.5-REPORT.md`, `A5-REPORT.md`. Детали — `memory/15-bait-app.md`.

## Что сделано 19.11.2026 (А8: темы окна)
- В ⚙ выбор «Цветовая гамма» из 10 тем (ночная синяя, графит, чёрная, зелёная, фиолетовая, кофейная, светлая, тёплая, голубая, контраст). Цвета — CSS-переменные `body[data-theme]` в `launcher/ui/index.html`, выбор в `settings.json` (`theme`).
- Кнопка «Логи» перенесена из шапки в ⚙. Детали — `memory/15-bait-app.md` (раздел А8).

## Что сделано 19.11.2026 (А7: Base = скелет + докачка)
- Base-установщик теперь без движка, голоса, офиса и модели. При первом запуске `launcher/components.js` + `components.json` качают: движок (CUDA 678 МБ при NVIDIA, иначе CPU 24 МБ) → модель (1056 МБ) → фоном голос (262 МБ) и офис (100 МБ).
- Источники: сначала официальные, затем резерв — репозиторий `ZyxelCat/Bite-Appdistrib-rezerv-downloads` (релизы `components-b12376`, `model-qwen3-1.7b`). Кэш `%LOCALAPPDATA%\Bait\cache`, распаковка `System32\tar.exe`, проверка sha256, докачка с обрыва.
- Full offline и portable не менялись. Отчёт `A7-REPORT.md`, детали — `memory/15-bait-app.md`.

## Что сделано 18.11.2026 (А6: мелочи, подпись, автообновление)
- Окно: поиск по беседам со сниппетом, экспорт беседы в markdown, «копировать» у ответа, размер текста A−/A+ (в `settings.json`).
- Подпись: `C:\BaitDev\tools\sign.ps1` — самоподписанный сертификат, подпись Bait.exe и установщиков; `.cer` в `dist`. SmartScreen полностью не снимается (нужен платный сертификат).
- Автообновление: `settings.updateFeed` → `update.json` `{version,url,notes}`, раздел в ⚙, «Скачать» открывает ссылку в браузере; установка поверх сохраняет данные.
- Отчёт `A6-REPORT.md`.
