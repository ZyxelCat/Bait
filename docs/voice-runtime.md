# voice-runtime — голосовой рантайм (ASR + TTS)

Папка `voice-runtime/` — **встроенный Python 3.11 (embedded, Windows)** с моделями распознавания и синтеза речи. Ничего не ставится в систему: всё исполняется из этой папки через `python.exe` / `pythonw.exe`. Назначение — локальный ASR (Vosk/Kaldi) и TTS (Silero) для Байта.

## Состав

| Что | Где | Зачем |
| --- | --- | --- |
| Python 3.11 embedded | `python.exe`, `pythonw.exe`, `python311.dll`, `python311.zip`, `*.pyd`, `vcruntime140*.dll` | Исполнение без установки Python в систему |
| Системные DLL | `libcrypto-3.dll`, `libssl-3.dll`, `libffi-8.dll`, `sqlite3.dll` | SSL/FFI/SQLite для embedded-питона |
| `Scripts/` | `vosk-transcriber.exe`, `torchrun.exe`, `torchfrtrace.exe`, `srt`, `srt-*` | CLI-инструменты: транскрибация, запуск PyTorch, утилиты субтитров |
| `model/` | Kaldi/Vosk русская модель (`am/`, `graph/`, `ivector/`, `conf/`, `README`) | ASR русский (см. WER в README: 11.79–31.97 в зависимости от теста) |
| `model-small-en/` | Kaldi/Vosk английская мобильная модель (`am/`, `graph/`, `ivector/`, `conf/`, `README`) | ASR английский (10.38 tedlium / 9.85 librispeech-clean; 0.11xRT, latency 0.15s) |
| `silero/` | `hub/` — `hubconf.py`, `models.yml`, `src/silero/` (`silero.py`, `tts_utils.py`, `utils.py`, `denoiser_utils.py`) | TTS через PyTorch Hub (`silero_tts`) |
| Модель TTS | `silero/hub/src/silero/model/v4_ru.pt` (≈40 МБ) | Русский голос v4 (Silero) |
| `share/` | man-страницы (`man1/`) | Документация утилит |
| `Lib/` | библиотечные файлы embedded-питона | Стандартный site-packages для embedded |

## Как запускается

### ASR (Vosk/Kaldi) — `vosk-transcriber`

```
voice-runtime\Scripts\vosk-transcriber.exe <вход.wav> [выход.txt]
```

- Исполняемый — `.exe`-обёртка над embedded Python (Zip archive с prepended data); shebang в скриптах указывает `C:\BaitDev\voice-runtime\python.exe`.
- Модели: `model/` (русский), `model-small-en/` (английский). Выбор языка — аргументом/конфигом транскрайбера (путь к папке модели).
- Формат: WAV (16 кГц моно — как ожидает Kaldi/Vosk), на выходе — текст/субтитры.
- Вспомогательные `srt-*` (`srt-deduplicate`, `srt-fixed-timeshift`, `srt-linear-timeshift`, `srt-lines-matching`, `srt-mux`, `srt-normalise`, `srt-play`, `srt-process`) — пост-обработка субтитров: таймшифты, дедупликация, мукс, проигрывание по таймингу.

### TTS (Silero) — `silero_tts`

Из `silero/hub/hubconf.py` (PyTorch Hub entry):

```python
torch.hub.load('snakers4/silero-models', 'silero_tts', language='ru', speaker='v4_ru')
```

- В репе — локальная копия: `silero/hub/src/silero/silero.py` → `silero_tts(language='ru', speaker='v4_ru', ...)`.
- Модель уже скачана: `silero/hub/src/silero/model/v4_ru.pt` — не тянет из интернета при наличии файла.
- `silero_tts` возвращает модель + utils (`apply_tts` из `tts_utils.py`); на выходе — WAV (PCM), без установки в систему.
- Доп. утилиты: `denoiser_utils.py` (шумоподавление), `utils.py` (audio I/O, batch), `tts_utils.py` (apply_tts, init_jit_model).
- `colab_utils.py`, `models.yml`, `requirements.txt` (только `torch`), `setup.cfg` — метаданные/конфиг списка моделей.

## Порты и временные файлы

- **Сетевых портов не открывает** — это библиотека/CLI, не сервер. Взаимодействие только через stdin/stdout и файлы.
- Временные файлы — стандартный `tempfile` embedded-питона; логи — в `logs/` проекта (не в `voice-runtime/`).
- `python311._pth` (46 байт) — изолирует embedded-интерпретатор от системного Python (site-packages не подхватывается).

## Как проверить (честно про то, что проверено)

Проверка «на моке» для voice-runtime невозможна как для прокси — тут не HTTP-сервер, а Python-библиотека/CLI с бинарными моделями. Ниже — что реально можно проверить в каждой среде и что именно уже проверено.

### 1. Состав папки (проверено по файлам на диске, Linux)

```
voice-runtime/
├─ python.exe, pythonw.exe, python311.dll, python311.zip, *.pyd, vcruntime140*.dll   — embedded Python 3.11
├─ Scripts/
│  ├─ vosk-transcriber.exe        — ASR (Vosk/Kaldi), .exe-обёртка над embedded Python
│  ├─ torchrun.exe, torchfrtrace.exe — PyTorch-обёртки (TTS-движок)
│  └─ srt, srt-deduplicate, srt-fixed-timeshift, srt-linear-timeshift,
│     srt-lines-matching, srt-mux, srt-normalise, srt-play, srt-process — субтитры
├─ model/         — русская Kaldi-модель (am/, graph/, ivector/, conf/, README с WER)
├─ model-small-en/ — английская мобильная Kaldi (am/, graph/, ivector/, conf/, README: 10.38/9.85, 0.11xRT)
├─ silero/hub/    — hubconf.py, models.yml, src/silero/ (silero.py, tts_utils.py, utils.py,
│                  denoiser_utils.py), модель v4_ru.pt (≈40 МБ)
└─ share/man/man1/ — документация утилит
```

Проверено чтением (не запуском): пути и файлы существуют; `silero/hub/hubconf.py` экспортирует `silero_stt/silero_tts/silero_te/silero_denoise`; `silero.py` — `silero_tts(language='ru', speaker='v4_ru', ...)` и `silero_stt(language='en'…)`; `srt`-скрипты имеют shebang `C:\BaitDev\voice-runtime\python.exe`.

### 2. Python (embedded, не ставить в систему)

- Проверка «версия интерпретатора» на Windows: `voice-runtime\python.exe -c "import sys; print(sys.version)"`. На Linux (Omarchy) `python.exe` — PE-бинарник → `cannot execute binary file`; **проверять на Windows**, не в этой песочнице.
- `python311._pth` (46 байт) изолирует embedded-интерпретатор: site-packages системы не подхватывается — это нормальное поведение, не поломка.
- Требования: Windows; torch — только для TTS (Silero), ASR (vosk-transcriber) torch не нужен. `requirements.txt` у silero — только `torch`.

### 3. ASR — vosk-transcriber (что проверить на Windows)

```
voice-runtime\Scripts\vosk-transcriber.exe <вход.wav> [выход.txt]
```

- Вход — WAV 16 кГц моно (как ждёт Kaldi/Vosk). Модель: `model/` (русский), `model-small-en/` (английский) — путь к папке модели аргумент/конфиг транскрайбера.
- Не проверять здесь: `.exe` не исполняется на Linux, а мок-апстрим для него нерелевантен (это не HTTP).
- Честно: **речевой запуск ASR в этой сессии не выполнялся** — только чтение структуры модели (README с WER-числами на месте).

### 4. TTS — Silero (что проверить на Windows)

```python
torch.hub.load('snakers4/silero-models', 'silero_tts', language='ru', speaker='v4_ru')
```

- В репе — локальная копия, не тянет из сети при наличии `silero/hub/src/silero/model/v4_ru.pt` (файл на месте, 40 МБ).
- `silero_tts` возвращает модель + utils (`apply_tts` из `tts_utils.py`); на выходе WAV (PCM).
- Проверить на Windows: `voice-runtime\python.exe -c "import torch"` — если torch нет в embedded-пакете, TTS не стартует (это ожидаемо, не баг доки).
- Честно: **запуск TTS не выполнялся** — нет torch в песочнице и нет Windows; описано по коду `silero.py` (193 строки) и `hubconf.py`.

### 5. Порты / временные файлы (проверено вживую — но это прокси, не voice-runtime)

- voice-runtime **не открывает сетевых портов** — CLI/библиотека, stdin/stdout и файлы. Вживую гонялись только `app/proxy.mjs` (порты 11535–11551) — это другой компонент.
- Временные файлы — стандартный tempfile embedded-питона; логи в `logs/` проекта.

### 6. Что НЕ проверено (не выдавать за рабочее)

- Реальный прогон `vosk-transcriber.exe` на WAV — нужен Windows + WAV 16 кГц.
- Реальный `silero_tts` синтез — нужен torch внутри embedded-питона.
- `srt-*` утилиты (таймшифты/дедуп/мукс/play) — shebang Windows-пути; на Linux не исполняются напрямую.
- `model-en/` в корне `voice-runtime/` **не существует** — английская модель это `model-small-en/` (путаница в старых доках — ловушка, не ошибка).

## Требования

- **Windows** (это Windows-рантайм: `.exe`, `.pyd`, `.dll`). На Linux (Omarchy) не исполняется — только читается/описывается.
- **Python 3.11 embedded** — уже внутри, ничего не ставить.
- **PyTorch** — для TTS (Silero). `torchrun.exe`/`torchfrtrace.exe` в `Scripts/` — обёртки; сам torch лежит в embedded-пакете (не в списке файлов, но `silero.py` импортирует `torch`). При отсутствии torch TTS не запустится; ASR (Vosk) — отдельный исполняемый, torch не нужен.
- **Никаких `pip install` в систему** — всё локально в `voice-runtime/`.

## Ловушки

- `model/` ≠ `model-en/`: в папке **нет** `model-en/` (в корне `voice-runtime/` его нет — только `model-small-en/`). Английская модель — `model-small-en/`, не `model-en/`.
- Пути в shebang — Windows (`C:\BaitDev\...`). На Linux скрипты не исполняемы напрямую.
- `vosk-transcriber.exe` — не настоящий PE, а Zip с prepended data; `file` определяет как «Zip archive, with extra data prepended».
- Silero `models.yml` — источник списка моделей; если файл удалён, `silero.py` пытается скачать `latest_silero_models.yml` из GitHub (нужен интернет).
- v4_ru — **v4**, не v5: в `silero_tts` доступны `['ru','en','de','es','fr']`; для ru актуальный speaker — `v4_ru` (файл именно `v4_ru.pt`).

## Не трогать

- `model/`, `model-small-en/`, `silero/hub/src/silero/model/v4_ru.pt` — бинарные модели (десятки–сотни МБ), не редактировать.
- `python.exe`, `python311.dll`, `*.pyd`, `vcruntime*.dll` — рантайм, не править.
- `Scripts/*.exe` — обёртки, не пересобирать.
- Версия/установщик/update.json — зона Байта.

## Устранение проблем (#36)

Симптом → причина → что делать. Проверяемо на Windows (это Windows-рантайм; на Linux — только чтение/док).

### torch / «не импортируется torch» при TTS
- Причина: `voice-runtime/` — embedded Python **без** site-packages системы (`python311._pth` изолирует). TTS (`silder_tts` / `torch.hub.load`) требует torch в embedded-пакете; `requirements.txt` у silero — только `torch`. ASR (`vosk-transcriber.exe`) torch НЕ нужен.
- Что делать: проверить `voice-runtime\python.exe -c "import torch"` на Windows. Если «no module named torch» — torch не установлен в embedded-пакет (ожидаемо в сборке без TTS); это не баг доки/кода. Не ставить в системный Python (правило рантайма).

### model-en / «модель не найдена»
- В корне `voice-runtime/` **нет** `model-en/`. Английская модель — `model-small-en/` (10.38/9.85 WER, 0.11xRT); русская — `model/` (WER 11.79–31.97). Ошибка «model-en not found» не означает поломку — неправильный путь из старых док.
- Русская директория с `am/`, `conf/`, `graph/`, `ivector/` + README с WER — корректна; отсутствие `model-en` — по дизайну.

### python311._pth / «не видит site-packages»
- 46 байт `_pth` намеренно изолируют embedded-интерпретатор от системного Python. Поведение нормальное, чинить не нужно. Если нужен системный пакет — это конец правила «ничего не ставить в систему»; не делайте этого без явной необходимости (зона Байта).

### shebang srt-* / vosk-transcriber.exe на Linux
- shebang скриптов `C:\BaitDev\voice-runtime\python.exe` — Windows-путь; на Linux не исполняются напрямую (проверять на Windows). `.exe`-обёртки (`vosk-transcriber.exe`, `torchrun.exe`) — Zip с prepended data (`file` → «Zip archive, with extra data prepended»), не PE-исполняемые на Linux — тоже Windows.

### WAV 16 кГц моно / «пустой результат ASR»
- ASR (Vosk/Kaldi) ждёт WAV 16 кГц моно. Не 44.1 кГц, не стерео — результаты пустые/плохие без явной ошибки. Проверить: `ffprobe -v error -show_entries stream=codec_name,sample_rate,channels -of default=noprint_wrappers=1 <файл>` (ffmpeg/ в проекте есть).
- Вход/выход: `voice-runtime\Scripts\vosk-transcriber.exe <вход.wav> [выход.txt]`; модель аргумент/конфиг (папка `model/` или `model-small-en/`).

### Ничего не слушает порт — это не отказ
- voice-runtime не открывает сетевых портов (CLI/библиотека, stdin/stdout/файлы). «Нет порта 11436» в voice-runtime — ожидаемо; 11436/11435 — это `app/proxy.mjs`, другой компонент (см. docs/proxy.md §"Порты").

### Что НЕ проверено (не выдавать за рабочее)
- Реальный прогон `vosk-transcriber.exe` на WAV (нужны Windows + WAV 16кГц моно) — в этой сессии выполнялось только чтение структуры каталога.
- Синтез `silero_tts` (нужен torch в embedded) — не выполнялся; описано по коду `silero.py` (193 строки) и `hubconf.py`.
- `srt-*` утилиты правкой не трогать (shebang Windows, стандарты).
