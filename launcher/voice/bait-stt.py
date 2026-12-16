# bait-stt.py - распознавание речи для Байта (Vosk).
#
# Режимы:
#   py -3 -X utf8 bait-stt.py --serve
#       Загружает модель один раз, печатает {"ready":true,"load":N,"model":"..."},
#       затем читает команды из stdin. На строку "listen" слушает микрофон до паузы
#       и печатает одну строку JSON {"text": "...", "seconds": N, "error": null}.
#       На "quit" выходит. Так модель не грузится заново на каждое нажатие кнопки.
#   py -3 -X utf8 bait-stt.py
#       Разовая запись (для тестов).
#
# Микрофон берётся тот, что выбран в Windows по умолчанию: перед каждой записью
# sounddevice перезапускается, иначе после переключения гарнитуры он слушал бы старый.
#
# Если задана вторая (английская) модель, при неуверенном русском распознавании
# тот же звук прогоняется через неё — так Байт понимает и английскую речь.
#
# После вывода результата процесс делает flush; выход - os._exit, потому что
# закрытие звукового потока Realtek на этой машине висит около минуты.
import argparse
import audioop
import json
import os
import queue
import shutil
import sys
import tempfile
import threading
import time

import sounddevice as sd
from vosk import KaldiRecognizer, Model, SetLogLevel

SetLogLevel(-1)

TARGET_RATE = 16000
CONF_MIN = 0.55  # ниже этого русское распознавание считаем неуверенным — пробуем английскую модель


def is_ascii(path):
    try:
        path.encode("ascii")
        return True
    except UnicodeEncodeError:
        return False


def ascii_cache_root():
    """Папка для копии модели, если путь установки содержит не-ASCII (Vosk её не читает)."""
    bases = [
        os.environ.get("LOCALAPPDATA") or "",
        os.environ.get("ProgramData") or "",
        tempfile.gettempdir(),
        "C:\\BaitRuntime",
    ]
    for b in bases:
        if not b or not is_ascii(b):
            continue
        dst = os.path.join(b, "Bait", "runtime")
        try:
            os.makedirs(dst, exist_ok=True)
            probe = os.path.join(dst, ".w")
            with open(probe, "w") as f:
                f.write("1")
            os.remove(probe)
            return dst
        except Exception:
            continue
    return ""


def ensure_ascii_dir(src, name):
    """Возвращает путь без не-ASCII символов: сам src или его копию в кэше."""
    if is_ascii(src):
        return src
    if not os.path.isdir(src):
        return src
    root = ascii_cache_root()
    if not root:
        return src
    dst = os.path.join(root, name)
    marker = os.path.join(dst, ".ready")
    if os.path.isfile(marker):
        return dst
    try:
        if os.path.isdir(dst):
            shutil.rmtree(dst, ignore_errors=True)
        shutil.copytree(src, dst)
        with open(marker, "w") as f:
            f.write(os.path.basename(src))
    except Exception:
        return src
    return dst


def find_model():
    """Ищем русскую модель от лучшей к самой лёгкой."""
    home = os.path.expanduser("~")
    for name in ("vosk-model-ru-0.42", "vosk-model-ru-0.22", "vosk-model-small-ru-0.22"):
        p = os.path.join(home, ".config", "opencode", name)
        if os.path.isdir(p):
            return p
    return ""


def find_model_en():
    """Английская модель: ищем voice-runtime вверх по папкам (dev и собранная версия)."""
    here = os.path.dirname(os.path.abspath(__file__))  # папка voice/
    d = here
    for _ in range(6):
        for name in ("model-en", "model-small-en"):
            p = os.path.join(d, "voice-runtime", name)
            if os.path.isdir(p):
                return p
        parent = os.path.dirname(d)
        if parent == d:
            break
        d = parent
    home = os.path.expanduser("~")
    for name in ("vosk-model-en-us-0.22", "vosk-model-small-en-us-0.15"):
        p = os.path.join(home, ".config", "opencode", name)
        if os.path.isdir(p):
            return p
    return ""


def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def refresh_audio():
    """Windows сменил микрофон по умолчанию — sounddevice должен это увидеть."""
    try:
        sd._terminate()
        sd._initialize()
    except Exception:
        pass


def default_input():
    try:
        return sd.query_devices(kind="input")
    except Exception:
        return None


def avg_conf(res):
    items = res.get("result") or []
    if not items:
        return 0.0
    try:
        return sum(float(i.get("conf") or 0) for i in items) / len(items)
    except Exception:
        return 0.0


def latin_share(text):
    """Доля латинских букв среди всех букв: помогает понять, что модель выдала не русский текст."""
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return 0.0
    return sum(1 for c in letters if c.isascii()) / len(letters)


def pick_language(text_ru, conf_ru, text_en, conf_en):
    """Какой результат отдать: русской или английской модели.

    Русская модель на английской речи выдаёт бессмысленные русские слова
    с уверенностью 0.7-0.8, поэтому порога по conf мало: английскую берём,
    когда она заметно увереннее (0.85 и +0.12), а на родной речи уверенности
    двух моделей близки — тогда остаётся русская.
    """
    if not text_en:
        return text_ru, conf_ru, "ru"
    if not text_ru:
        # одно короткое слово на шуме («the») — не считаем речью
        words = text_en.split()
        if conf_en >= 0.7 and (len(words) >= 2 or (len(words) == 1 and len(words[0]) >= 4)):
            return text_en, conf_en, "en"
        return text_ru, conf_ru, "ru"
    if latin_share(text_ru) > 0.3:
        return text_en, conf_en, "en"
    if conf_en >= 0.88 and conf_en >= conf_ru + 0.06:
        return text_en, conf_en, "en"
    return text_ru, conf_ru, "ru"


def recognize(model, pcm):
    if model is None or not pcm:
        return "", 0.0
    rec = KaldiRecognizer(model, TARGET_RATE)
    try:
        rec.SetWords(True)
    except Exception:
        pass
    try:
        rec.AcceptWaveform(pcm)
        res = json.loads(rec.FinalResult())
    except Exception:
        return "", 0.0
    return (res.get("text") or "").strip(), avg_conf(res)


def recognize_file(model, model_en, path):
    """Проверка на готовом wav-файле (диагностика, без микрофона)."""
    import wave

    wf = wave.open(path, "rb")
    if wf.getframerate() != TARGET_RATE or wf.getnchannels() != 1:
        return {"text": "", "error": "WAV_ERROR: нужен wav 16000 Гц, моно"}
    pcm = wf.readframes(wf.getnframes())
    wf.close()
    text, conf = recognize(model, pcm)
    lang = "ru"
    if model_en is not None and pcm:
        text_en, conf_en = recognize(model_en, pcm)
        text, conf, lang = pick_language(text, conf, text_en, conf_en)
    return {"text": text, "lang": lang, "conf": round(conf, 3), "error": None}


def listen_once(model, state, max_seconds, silence, no_speech):
    """Записывает фразу и распознаёт. state хранит английскую модель (грузится в фоне)."""
    refresh_audio()
    dev = default_input()
    if not dev:
        return {"text": "", "seconds": 0, "error": "MIC_ERROR: микрофон не найден"}
    try:
        rate = int(dev.get("default_samplerate") or 48000)
    except Exception:
        rate = 48000
    dev_index = dev.get("index")

    q = queue.Queue()
    pcm_parts = []

    def cb(indata, frames, t, status):
        data = bytes(indata)
        if rate != TARGET_RATE:
            try:
                data, _ = audioop.ratecv(data, 2, 1, rate, TARGET_RATE, None)
            except Exception:
                return
        pcm_parts.append(data)
        q.put(data)

    t0 = time.time()
    try:
        stream = sd.RawInputStream(
            device=dev_index,
            samplerate=rate,
            blocksize=int(rate * 0.1),
            dtype="int16",
            channels=1,
            callback=cb,
        )
        stream.start()
    except Exception as e:
        return {"text": "", "seconds": 0, "error": f"MIC_ERROR: {e}"}

    # калибровка шума по первым ~0.6 c
    noise = []
    threshold = 0.018
    started = False
    last_voice = 0.0
    loud_run = 0
    peak = 0.0
    deadline = time.time() + max_seconds
    no_speech_deadline = time.time() + no_speech

    try:
        while time.time() < deadline:
            try:
                chunk = q.get(timeout=0.5)
            except queue.Empty:
                if not started and time.time() > no_speech_deadline:
                    break
                if started and time.time() - last_voice > silence:
                    break
                continue

            rms = max(audioop.rms(chunk, 2), 1) / 32768.0
            peak = max(peak, rms)

            if not started and len(noise) < 6:
                noise.append(rms)
                if len(noise) == 6:
                    avg = sum(noise) / len(noise)
                    threshold = max(0.012, min(avg * 2.5, 0.05))
                continue

            if rms > threshold:
                loud_run += 1
                last_voice = time.time()
                if not started and loud_run >= 2:
                    started = True
            else:
                loud_run = 0
                if started and time.time() - last_voice > silence:
                    break
                elif not started and time.time() > no_speech_deadline:
                    break

        pcm = b"".join(pcm_parts)
        text, conf, lang = "", 0.0, "ru"
        # английская модель грузится в фоне и может быть ещё не готова: пока звук
        # записывался, она как раз успевает загрузиться, поэтому ждём её до 15 c,
        # иначе английская речь распозналась бы русской моделью как бессмыслица
        if started and peak > threshold and state.get("en") is None:
            ev = state.get("en_ready")
            if ev is not None:
                ev.wait(15)
        model_en = state.get("en")
        # речи не было: тишина или шум тише порога — не отдаём «услышанное»
        # (английская модель на тишине уверенно выдаёт «the» и прочий мусор)
        if started and peak > threshold:
            text, conf = recognize(model, pcm)
            if model_en is not None and pcm:
                text_en, conf_en = recognize(model_en, pcm)
                text, conf, lang = pick_language(text, conf, text_en, conf_en)
        return {
            "text": text,
            "lang": lang,
            "conf": round(conf, 3),
            "seconds": round(time.time() - t0, 1),
            "rate": rate,
            "mic": str(dev.get("name") or ""),
            "threshold": round(threshold, 4),
            "peak": round(peak, 4),
            "error": None,
        }
    except Exception as e:
        return {"text": "", "seconds": round(time.time() - t0, 1), "error": f"LISTEN_ERROR: {e}"}
    finally:
        try:
            stream.stop()
            stream.close()
        except Exception:
            pass


def load_model(path, tag):
    path = ensure_ascii_dir(path, "vosk-model" + tag)
    m = Model(path)
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="")
    ap.add_argument("--model-en", default="")
    ap.add_argument("--serve", action="store_true")
    ap.add_argument("--wav", default="")
    ap.add_argument("--max-seconds", type=float, default=20.0)
    ap.add_argument("--silence", type=float, default=1.5)
    ap.add_argument("--no-speech", type=float, default=7.0)
    args = ap.parse_args()

    model_dir = args.model or find_model()
    if not model_dir or not os.path.isdir(model_dir):
        out({"ready": False, "error": "MODEL_NOT_FOUND"})
        os._exit(4)

    en_dir = args.model_en or find_model_en()

    # Vosk (нативная C-библиотека) не открывает путь с кириллицей:
    # «MODEL_LOAD_ERROR: Failed to create a model». Делаем копию в ASCII-путь.
    t0 = time.time()
    try:
        model = load_model(model_dir, "")
    except Exception as e:
        out({"ready": False, "error": f"MODEL_LOAD_ERROR: {e}"})
        os._exit(5)

    # английская модель грузится в фоне: русское распознавание готово сразу,
    # а большая вторая модель (около 2 ГБ) не задерживает запуск
    state = {"en": None, "en_ready": threading.Event()}

    def load_en():
        try:
            state["en"] = load_model(en_dir, "-en")
        except Exception:
            state["en"] = None
        finally:
            state["en_ready"].set()

    load = round(time.time() - t0, 1)

    if not args.serve:
        if en_dir and os.path.isdir(en_dir):
            load_en()
        if args.wav:
            out(recognize_file(model, state["en"], args.wav))
        else:
            out(listen_once(model, state, args.max_seconds, args.silence, args.no_speech))
        os._exit(0)

    out({
        "ready": True,
        "load": load,
        "model": os.path.basename(os.path.normpath(model_dir)),
        "model_en": os.path.basename(os.path.normpath(en_dir)) if en_dir else "",
    })

    if en_dir and os.path.isdir(en_dir):
        threading.Thread(target=load_en, daemon=True).start()

    for line in sys.stdin:
        cmd = line.strip().lower()
        if cmd == "listen":
            out(listen_once(model, state, args.max_seconds, args.silence, args.no_speech))
        elif cmd == "quit":
            break
    os._exit(0)


if __name__ == "__main__":
    main()
