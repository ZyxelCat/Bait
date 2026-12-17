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
