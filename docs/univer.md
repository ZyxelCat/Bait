# Univer CLI — команды и ловушки

CLI лежит в **`dist/Bait/univer/univer-cli/`** (в бандле — `dist/Bait/univer/univer-cli/`). Это **Univer CLI 0.6.0** (`package.json`: `"bin": {"univer": "dist/bin.js"}`, `"type": "module"`, `engines: node >=24`). Назначение — agent-friendly авторинг и верификация офисного содержимого: создание/чтение `.univer`-файлов, импорт/экспорт XLSX/DOCX/PPTX, рендер в PNG/PDF, выполнение Facade-кода.

## Где лежит и как запускать

- Путь: `dist/Bait/univer/univer-cli/dist/bin.js` (в собранном бандле — `dist/Bait/univer/univer-cli/dist/bin.js`).
- Запуск: `node dist/Bait/univer/univer-cli/dist/bin.js …` (или `npx univer …` после `npm install` — но в проекте это уже собранный артефакт, `node_modules/` рядом есть).
- Требование: **Node ≥ 24** (`engines` в package.json). На Linux (Omarchy) работает — это чистый Node, не Windows-рантайм.
- Версия: `node dist/bin.js --version` → `0.6.0`.
- Сборка: `dist/bin.js` (5.3 МБ) + `dist/chunks/*.js` (139 чанков), `dist/browser/` (headless-рендер: `index.html`, `assets/`, `collab-web/`, `render-runtime-client/`), `dist/daemon.js`, `dist/runtime-worker.js`, `dist/upgrade-worker.js`, `dist/skills/`.

## Команды (по группам из `--help`)

### Univerfile (файл-контейнер)

| Команда | Что делает |
| --- | --- |
| `new [options] <file.univer>` | Создать пустой `.univer` (без Unit внутри) |
| `open [options] <file.univer>` | Напечатать Viewer URL для локального `.univer` |
| `status [options] <file.univer>` | Показать Unit и Worktree status |
| `optimize [options] <file.univer>` | Записать copy-only оптимизированный `.univer` |

### Data Exchange (импорт/экспорт)

| Команда | Что делает |
| --- | --- |
| `import [options] <target.univer>` | Импорт локального файла или HTTP(S) URL как Sheet/Base/Doc/Slide Unit |
| `export [options] <file.univer> <output>` | Экспорт Unit в **XLSX, CSV, TSV, DOCX, PPTX** |

Опции `import`:
- `--file <source>` — локальный путь или HTTP(S) URL (XLS/XLSX/XLSM/CSV/TSV/DOC/DOCX/PPT/PPTX).
- `--type <kind>` — `sheet` | `base` | `doc` | `slide` (если не указан — угадывается по суффиксу источника).
- `--name <name>` — имя импортированного Unit.
- `--worktree <id>` — импортировать в существующий writable Worktree.
- `--formula-calculation <mode>` — `forced` | `when_empty` | `no` (политика расчёта формул при конвертации Sheet).
- `--json` — структурированный JSON-вывод.

Опции `export`:
- `--worktree <id>` (по умолчанию trunk), `--unit <id>` (обязателен, если в скоупе >1 Unit).
- `--sheet <name>` / `--table <name>` — имя листа/таблицы для CSV/TSV.
- `--formula-calculation <mode>`, `--json`.

### Collaboration / Worktree

- `worktree` — управление локальными Univerfile Worktrees (ветки внутри `.univer`).
- `unit` — управление Units в локальном Univerfile.

### Unit Operations

| Команда | Что делает |
| --- | --- |
| `execute [options] <file.univer>` | Выполнить **доверенный Facade-код** и закоммитить захваченные мутации |
| `inspect [options] <target> <arguments...>` | Инспект структурированного содержимого (workbook/worksheet/range/document/paragraph/presentation/slide/base/board/board-element) |
| `lint [options]` | Lint браузерного рендера Unit layout (пока только Slide) |

`execute`:
- `-e, --code <code>` — inline Facade-код; `--script <path>` — многострочный код из файла.
- `--worktree <id>`, `--unit <id>`, `--json`.
- Важно: **явно возвращайте значения** — bare expressions и `console.log` не попадают в readback. Read-only код не создаёт revision.

`inspect`:
- `target` — один из: `workbook`, `worksheet`, `range`, `document`, `paragraph`, `presentation`, `slide`, `base`, `board`, `board-element`.
- `--worksheet <selector>`, `--unit <id>`, `--trunk` / `--worktree <id>`, `--json`.

### Rendering (headless Chromium)

| Команда | Что делает |
| --- | --- |
| `screenshot [options] <file.univer>` | Рендер Unit в PNG |
| `print-pdf [options] <file.univer> <output.pdf>` | Печать Unit в PDF |

`screenshot` (самая полезная для проверки):
- `--unit <id>`, `--worktree <id>` (по умолчанию trunk).
- `--pages <pages>` — например `1,3-5,cover` или `all`.
- `--contact-slide` + `--tile <cols>x<rows>` (например `4x2`) — контактный слайд-сетка.
- `--sheet <name>` + `--range <a1-range>` (например `B2:H40`) — диапазон листа.
- `--region <left,top,width,height>`, `--elements <ids>`, `--padding <px>`, `--scale <0.1–4>`.
- `--out <dir>` (по умолчанию `./screenshots`), `--json`.

### Authoring / Resources

- `compile-svg [options] <file.svg>` — скомпилировать SVG в Univer Slide Facade-код (и опционально применить).
- `compile-typst [options] <bundle>` — скомпилировать Typst bundle и создать Doc в Worktree.
- `resources` — найти/экспортировать SVG-ресурсы из multi-registry каталога.
- `api [symbols...]` — офлайн-справочник Univer Facade API.

## Известные ловушки (проверено на файлах проекта)

1. **Node ≥ 24 обязателен.** `engines: {"node": ">=24.0.0"}` — на Node 18/20 CLI упадёт на этапе импорта ESM-чанков (синтаксис/`require(esm)`). Проверять `node --version` перед запуском.
2. **`puppeteer-core` + `@puppeteer/browsers`** — рендер (`screenshot`, `print-pdf`, `lint`) поднимает headless Chromium. На Linux без дисплея нужен `--no-sandbox`/`xvfb-run` или `PUPPETEER_EXECUTABLE_PATH` на уже скачанный Chrome; `puppeteer-core` сам браузер не ставит — скачивание через `@puppeteer/browsers` (в `node_modules/` есть). Нет дисплея → `Error: Failed to launch the browser process`.
3. **Кодировка имён файлов.** CLI работает с путями как есть; на Linux с кириллицей/спецсимволами в имени `.univer`/источника — `ERR_INVALID_ARG_VALUE`/ENOENT. Использовать ASCII-пути для импорта/экспорта, кириллицу — только внутри содержимого (через `--name`/`--code`).
4. **`import` угадывает тип по суффиксу источника**, но надёжнее всегда давать `--type` явно (иначе `.xlsx`→sheet, `.docx`→doc — а CSV может уйти не в sheet).
5. **`export` требует `--unit`**, если в `.univer` больше одного Unit; иначе «ambiguous scope». Сначала `univer status` / `inspect workbook`.
6. **`execute` не возвращает console.log** — только явный `return`. Read-only код не создаёт revision (это фича, не баг — для проверки без записи).
7. **`--json`** — почти у всех команд есть; для агентской работы (парсинг) использовать его, а не human-readable вывод.
8. **`new` создаёт пустой контейнер без Unit** — `--name` только «compatibility placeholder», реального Unit внутри нет; чтобы наполнить — `import` / `execute`.
9. **Worktree по умолчанию — trunk.** Для записи в ветку нужен `--worktree <id>` (иначе изменения уйдут в trunk, и `status` покажет расхождение).
10. **Формулы**: `--formula-calculation` влияет на импорт/экспорт Sheet. `forced` — пересчитать всё (медленно, но честно), `no` — оставить как есть (может дать устаревшие значения в XLSX). Для проверки данных — `forced`.

## Рецепты (проверено по `--help` CLI 0.6.0, зона GigaChat)

Примеры ниже — реальные флаги из захваченного `node dist/bin.js … --help` (не выдуманы). Полный прогон в песочнице не выполнен: `new` требует демон/headless Chromium (`Daemon did not start within 10000ms` в окружении без дисплея) — команды корректны по сигнатурам CLI, но запускать там, где рендер работает (Windows-бандл/`xvfb-run`/`PUPPETEER_EXECUTABLE_PATH`).

### 1. XLSX из CSV

```bash
node dist/Bait/univer/univer-cli/dist/bin.js import ./report.univer --file ./data.csv --type sheet --name "Отчёт" --formula-calculation forced --json
node dist/Bait/univer/univer-cli/dist/bin.js export ./report.univer ./report.xlsx --unit <unit-id> --sheet "Отчёт" --formula-calculation forced --json
```

- `import --file` принимает локальный путь или HTTP(S) URL (XLS/XLSX/XLSM/CSV/TSV/DOC/DOCX/PPT/PPTX).
- `--type sheet` обязателен для CSV — иначе импорт угадывает по суффиксу источника и может увести не в sheet.
- `export` требует `--unit` (если в файле >1 Unit) и `--sheet`/`--table` для CSV/TSV-целевого.

### 2. DOCX (документ)

```bash
node dist/Bait/univer/univer-cli/dist/bin.js import ./letter.univer --file ./draft.docx --type doc --name "Письмо" --json
node dist/Bait/univer/univer-cli/dist/bin.js export ./letter.univer ./letter.docx --unit <unit-id> --json
```

- `--type doc` (не `document` — CLI принимает `sheet|base|doc|slide`).

### 3. Чтение таблицы (инспект + диапазон)

```bash
node dist/Bait/univer/univer-cli/dist/bin.js inspect workbook ./report.univer --json
node dist/Bait/univer/univer-cli/dist/bin.js inspect worksheet ./report.univer --worksheet <selector> --unit <unit-id> --json
node dist/Bait/univer/univer-cli/dist/bin.js inspect range ./report.univer --worksheet <selector> B2:H40 --unit <unit-id> --json
```

- `inspect` цели: `workbook|worksheet|range|document|paragraph|presentation|slide|base|board|board-element`.
- Сначала `inspect workbook` (список Unit и листов), затем `--worksheet`/`--unit` — иначе «ambiguous».

### 4. PDF (печать Unit)

```bash
node dist/Bait/univer/univer-cli/dist/bin.js print-pdf ./slides.univer ./slides.pdf --unit <unit-id> --json
```

### 5. PNG (скриншот диапазона листа / слайдов)

```bash
node dist/Bait/univer/univer-cli/dist/bin.js screenshot ./report.univer --unit <unit-id> --sheet "Отчёт" --range B2:H40 --out ./screenshots --scale 1 --padding 8 --json
node dist/Bait/univer/univer-cli/dist/bin.js screenshot ./slides.univer --unit <unit-id> --pages 1,3-5,cover --contact-slide --tile 4x2 --out ./screenshots --json
```

- `--pages` принимает `1,3-5,cover` или `all`; `--contact-slide` + `--tile <cols>x<rows>` — контактный слайд-сетка.
- `--region <left,top,width,height>` / `--elements <ids>` — для Board (не лист).
- `--scale` 0.1–4.

### Общие для всех рецептов

- `--json` везде для агентского парсинга; human-readable вывод — только глазами.
- `--worktree <id>` для записи в ветку (по умолчанию trunk).
- `execute` — если рецепт «сделай файл кодом»: `-e <code>` / `--script <path>`, ответ только через явный `return`, read-only не создаёт revision.
- `new` сам по себе не наполняет — пустой контейнер без Unit; наполнение идёт `import`/`execute`.
- Формулы при проверке данных — `--formula-calculation forced` (не `no`).

## Что НЕ трогать

- `dist/Bait/univer/univer-cli/dist/` (bin.js, chunks/, browser/, daemon.js) — собранный бандл, не пересобирать.
- `dist/Bait/univer/univer-cli/node_modules/` — зависимости (в т.ч. `zod/v4`, `puppeteer-core`, `libsql`), не править.
- `package.json`/версию/`update.json` — зона Байта.
- На Linux CLI только читает/пишет `.univer` и гоняет headless-рендер — Windows-бинарники не нужны.
