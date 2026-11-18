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
import time

import sounddevice as sd
from vosk import KaldiRecognizer, Model, SetLogLevel

SetLogLevel(-1)

TARGET_RATE = 16000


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
    home = os.path.expanduser("~")
    for name in ("vosk-model-ru-0.22", "vosk-model-ru-0.42", "vosk-model-small-ru-0.22"):
        p = os.path.join(home, ".config", "opencode", name)
        if os.path.isdir(p):
            return p
    return ""


def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def pick_rate():
    try:
        d = sd.query_devices(kind="input")
        return int(d["default_samplerate"] or 48000)
    except Exception:
        return 48000


def listen_once(model, max_seconds, silence, no_speech):
    rec = KaldiRecognizer(model, TARGET_RATE)
    q = queue.Queue()
    rate = pick_rate()

    def cb(indata, frames, t, status):
        data = bytes(indata)
        if rate != TARGET_RATE:
            try:
                data, _ = audioop.ratecv(data, 2, 1, rate, TARGET_RATE, None)
            except Exception:
                return
        q.put(data)

    t0 = time.time()
    try:
        stream = sd.RawInputStream(samplerate=rate, blocksize=int(rate * 0.1), dtype="int16", channels=1, callback=cb)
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
                    threshold = max(0.018, min(avg * 3.0, 0.06))
                continue

            if rms > threshold:
                loud_run += 1
                last_voice = time.time()
                if not started and loud_run >= 3:
                    started = True
                rec.AcceptWaveform(chunk)
            else:
                loud_run = 0
                if started:
                    rec.AcceptWaveform(chunk)
                    if time.time() - last_voice > silence:
                        break
                elif time.time() > no_speech_deadline:
                    break

        res = json.loads(rec.FinalResult())
        text = (res.get("text") or "").strip()
        return {
            "text": text,
            "seconds": round(time.time() - t0, 1),
            "rate": rate,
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="")
    ap.add_argument("--serve", action="store_true")
    ap.add_argument("--max-seconds", type=float, default=20.0)
    ap.add_argument("--silence", type=float, default=1.5)
    ap.add_argument("--no-speech", type=float, default=7.0)
    args = ap.parse_args()

    model_dir = args.model or find_model()
    if not model_dir or not os.path.isdir(model_dir):
        out({"ready": False, "error": "MODEL_NOT_FOUND"})
        os._exit(4)

    # Vosk (нативная C-библиотека) не открывает путь с кириллицей:
    # «MODEL_LOAD_ERROR: Failed to create a model». Делаем копию в ASCII-путь.
    model_dir = ensure_ascii_dir(model_dir, "vosk-model")

    t0 = time.time()
    try:
        model = Model(model_dir)
    except Exception as e:
        out({"ready": False, "error": f"MODEL_LOAD_ERROR: {e}"})
        os._exit(5)
    load = round(time.time() - t0, 1)

    if not args.serve:
        out(listen_once(model, args.max_seconds, args.silence, args.no_speech))
        os._exit(0)

    out({"ready": True, "load": load, "model": os.path.basename(model_dir)})

    for line in sys.stdin:
        cmd = line.strip().lower()
        if cmd == "listen":
            out(listen_once(model, args.max_seconds, args.silence, args.no_speech))
        elif cmd == "quit":
            break
    os._exit(0)


if __name__ == "__main__":
    main()
