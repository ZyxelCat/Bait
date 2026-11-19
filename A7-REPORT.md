# A7 — Base-версия как «скелет» с докачкой компонентов

Дата: 19.11.2026. Версия 0.1.0.

## Задача

Оставить в Base-установщике только скелет (Electron + код + память), а движок,
модель, голос и офис докачивать при первом запуске. Full offline и portable
не меняются — там всё внутри.

## Что сделано

### 1. Резервные копии архивов

Репозиторий `ZyxelCat/Bite-Appdistrib-rezerv-downloads` (публичный). Два релиза:

- `components-b12376` — 8 архивов, 1.6 ГБ:
  `engine-cpu.zip` 24 МБ, `engine-cuda.zip` 305 МБ, `cudart-cuda.zip` 373 МБ,
  `python-3.11.9-embed-amd64.zip` 11 МБ, `vosk-model-small-ru-0.22.zip` 44 МБ,
  `voice-pkgs.zip` 162 МБ, `silero-hub.zip` 34 МБ, `univer-cli.zip` 100 МБ.
- `model-qwen3-1.7b` — `qwen3-1.7b-q4km.gguf` 1056 МБ.

Все ссылки проверены `HEAD` — 200 и верный размер. Контрольные суммы sha256 —
в `launcher/components.json`.

Важно: GitHub не даёт создать релиз в пустом репозитории (HTTP 422
«Repository is empty») — сначала нужен хотя бы один коммит. Поэтому в репозитории
лежит `README.md` с описанием архивов.

### 2. Манифест и загрузчик

`launcher/components.json` — части и компоненты:

| Компонент | Части | Готовность |
| --- | --- | --- |
| `engine-cuda` | engine-cuda + cudart-cuda (678 МБ) | `engine/llama-server.exe`, `engine/cublasLt64_12.dll` |
| `engine-cpu` | engine-cpu (24 МБ) | `engine/llama-server.exe` |
| `voice` | python-embed + vosk-model + voice-pkgs + silero-hub (262 МБ) | `voice-runtime/python.exe`, `.../model`, `.../Lib/site-packages/torch`, `.../silero/hub` |
| `univer` | univer-cli (100 МБ) | `univer/univer-cli/dist/bin.js` |

`launcher/components.js`:

- докачка с места обрыва (`Range`), при отказе сервера — заново;
- **перебор URL**: сначала официальный источник, затем наша копия на GitHub;
- проверка `sha256` после скачивания, битый файл удаляется и качается заново;
- распаковка `C:\Windows\System32\tar.exe` (bsdtar 3.8.9 умеет zip);
- кэш архивов `%LOCALAPPDATA%\Bait\cache` — переустановка не качает заново;
- `p.write` — дописать файл после распаковки (нужно для `python311._pth`);
- `p.rename` — переименовать папку (Vosk-модель → `model`);
- `pickEngine()` — `nvidia-smi.exe -L` из System32: есть GPU → CUDA, нет → CPU.

### 3. Встраивание в приложение

`launcher/main.js`, `boot()`:

1. выбор движка и его докачка (прогресс «скачиваю движок 40% · 6 МБ/с»);
2. модель (`ensureModel`, теперь перебирает `config.modelUrls`: HuggingFace →
   наш GitHub);
3. запуск движка и прокси → состояние «готов»;
4. **фоном** (`backgroundExtras`) голос и офис — чат уже работает, сверху
   тонкая полоска «докачиваю голос 43%»; после готовности голоса поднимается
   STT-сервис (`voice.startServer`).

`launcher/config.js`: `pythonExe` и `sttModel` стали геттерами — иначе путь
к `voice-runtime` запоминался при старте, когда Python ещё не скачан.
Добавлен `modelUrls` (основной + резервный).

Кнопка «Голос» до готовности компонента отвечает «голос ещё докачивается, подожди».

### 4. Установщик

`installer\bait.iss`: папки `engine`, `voice-runtime`, `univer` и модель
попадают в установку **только** при `/DFlavor=full`; в Base их нет.
`NeedDiskMb` для Base — 5 ГБ (позже докачается ~2.1 ГБ). Деинсталлятор удаляет
и `engine`.

## Итоговые размеры

| Файл | Было | Стало |
| --- | --- | --- |
| `Bait-Base-Internet-Setup-0.1.0.exe` | 682 МБ | **93 МБ** |
| Base на диске после установки | 2733 МБ | **328 МБ** |
| `Bait-Full-Offline-Setup-0.1.0.exe` | 1718 МБ | 1718 МБ (не менялся) |
| `Bait-Portable-Offline-0.1.0.zip` | 2297 МБ | 2297 МБ (не менялся) |

## Проверки

Скелет (копия установленных файлов без `engine`, `voice-runtime`, `univer`,
с моделью) в `C:\BaitTest2\Bait`:

- движок скачался (678 МБ, 4–8 МБ/с), распаковался, приложение стало «готово»;
- модель на месте — повторно не качалась;
- голос и офис докачались фоном: `python.exe`, `model`, `torch`, `silero\hub`,
  `univer-cli\dist\bin.js` — всё на месте;
- чат отвечает, микрофон входит в «слушаю…», офисный инструмент создал
  `Расходы за сегодня.xlsx`;
- резерв: тест `tools/test-fallback.js` — первый URL битый, загрузка ушла
  на второй источник и завершилась успешно;
- кэш `%LOCALAPPDATA%\Bait\cache` заполнился семью архивами.

Установка настоящего Base-установщика в `C:\BaitTest\Bait`:

- после установки 328 МБ, папок `engine`, `voice-runtime`, `univer` нет;
- запуск: движок распаковался из кэша, модель скачалась с HuggingFace
  (1056 МБ, 10.5 МБ/с), голос и офис распаковались фоном → «готов»;
- чат, микрофон («слушаю…»), Excel-файл — работают;
- удаление: сначала оставались служебные маркеры `.bait-*` в корне — добавлены
  в `[UninstallDelete]`; повторная проверка после пересборки — папка исчезает
  полностью, процессов `Bait`/`llama-server` не остаётся.

Не удаляется намеренно: `%LOCALAPPDATA%\Bait\cache` (кэш архивов) — он экономит
трафик при переустановке; удаляется вручную.

## Цена

- Base-установщик: 93 МБ вместо 682; на диске 328 МБ (только Electron + код + память).
- Первый запуск: движок 678 МБ (CUDA) или 24 МБ (CPU) + модель 1056 МБ,
  затем фоном голос 262 МБ и офис 100 МБ. Итого ≈2.1 ГБ и +0.4 ГБ фоном.
- Кэш архивов занимает столько же, сколько скачано (можно удалить вручную;
  при переустановке он экономит трафик).

## Файлы

- `launcher/components.js`, `launcher/components.json` — новое;
- `launcher/main.js` — `boot`, `backgroundExtras`, `startVoiceServer`, `ensureModel`;
- `launcher/config.js` — геттеры, `modelUrls`;
- `launcher/ui/index.html`, `launcher/ui/app.js` — полоска фоновой докачки,
  «скачиваю движок/модель» вместо всегда «модель»;
- `installer/bait.iss` — Base без тяжёлых папок;
- `tools/test-fallback.js` — проверка перебора источников.
