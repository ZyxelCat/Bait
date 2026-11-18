# -*- coding: utf-8 -*-
"""Нейроголос Silero TTS (русский, офлайн) для окна Байта.

Два режима:
  разовый:  python -X utf8 silero_speak.py --text <file> --out <wav> --speaker eugene
  сервис:   python -X utf8 silero_speak.py --serve
    Сервис читает stdin по строке JSON: {"text": "...", "out": "D:/x.wav", "speaker": "eugene"}
    и отвечает строкой JSON: {"ok": true, "out": "...", "ms": 1234} или {"ok": false, "error": "..."}.
    При старте печатает {"ready": true, "speakers": [...]}.

Модель v4_ru лежит рядом с программой: voice-runtime\\silero\\hub (кэш torch.hub) — сеть не нужна.
Голоса: eugene (Евгений), aidar, baya, kseniya, xenia, random.
"""
import argparse
import json
import os
import shutil
import sys
import tempfile
import time
import wave

MAX_TEXT = 4800
CHUNK = 700  # Silero падает на длинном тексте — режем по предложениям


def is_ascii(path):
    try:
        path.encode("ascii")
        return True
    except UnicodeEncodeError:
        return False


def ascii_cache_root():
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
    """torch.hub с локальным путём капризен к кириллице — копируем в ASCII-кэш."""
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



def split_text(text, limit):
    if len(text) <= limit:
        return [text]
    parts = []
    rest = text
    while len(rest) > limit:
        window = rest[:limit]
        cut = -1
        for sep in (". ", "! ", "? ", "; ", ", ", " "):
            cut = window.rfind(sep)
            if cut > limit * 0.4:
                break
            cut = -1
        if cut <= 0:
            cut = limit
        else:
            cut += 1
        parts.append(rest[:cut].strip())
        rest = rest[cut:].strip()
    if rest:
        parts.append(rest)
    return [p for p in parts if p]


def hub_candidates(hint):
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.abspath(os.path.join(here, "..", ".."))
    out = []
    if hint:
        out.append(hint)
    out.append(os.path.join(root, "voice-runtime", "silero", "hub"))
    out.append(os.path.join(os.path.expanduser("~"), ".cache", "torch", "hub", "snakers4_silero-models_master"))
    return out


def load_model(hint):
    import torch

    for d in hub_candidates(hint):
        if os.path.isfile(os.path.join(d, "hubconf.py")):
            try:
                model, _ = torch.hub.load(
                    repo_or_dir=ensure_ascii_dir(d, "silero-hub"),
                    source="local",
                    model="silero_tts",
                    language="ru",
                    speaker="v4_ru",
                    trust_repo=True,
                )
                return model
            except Exception as e:
                print("WARN: local load failed:", str(e)[:160], file=sys.stderr)
    model, _ = torch.hub.load(
        repo_or_dir="snakers4/silero-models",
        model="silero_tts",
        language="ru",
        speaker="v4_ru",
        trust_repo=True,
    )
    return model


def synth(model, text, out_path, speaker, gain=1.5):
    """Синтез в WAV. Возвращает число символов или бросает исключение."""
    import torch

    text = (text or "").strip()
    if not text:
        raise ValueError("пустой текст")
    if len(text) > MAX_TEXT:
        text = text[:MAX_TEXT]

    spk = speaker or "eugene"
    try:
        speakers = list(model.speakers)
    except Exception:
        speakers = []
    if speakers and spk not in speakers:
        spk = "eugene"

    pieces = []
    with torch.no_grad():
        for ch in split_text(text, CHUNK):
            try:
                a = model.apply_tts(text=ch, speaker=spk, sample_rate=48000)
            except Exception:
                continue
            if a is not None and getattr(a, "numel", lambda: 0)() > 0:
                pieces.append(a.flatten())
    if not pieces:
        raise RuntimeError("tts: все части не синтезировались")

    audio = torch.cat(pieces)
    data_f = audio.numpy() * 32767
    peak = float(abs(data_f).max()) if data_f.size else 1.0
    eff = gain
    if peak > 0:
        eff = min(eff, 0.92 * 32767 / peak)
    data = (data_f * eff).astype("int16")
    with wave.open(out_path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(48000)
        w.writeframes(data.tobytes())
    return len(text)


def serve(model):
    print(json.dumps({"ready": True, "speakers": list(model.speakers)}), flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue
        if req.get("quit"):
            print(json.dumps({"ok": True, "bye": True}), flush=True)
            return 0
        t0 = time.time()
        try:
            out = str(req.get("out") or "")
            if not out:
                raise ValueError("нет пути к wav")
            n = synth(model, req.get("text") or "", out, req.get("speaker") or "eugene")
            print(json.dumps({"ok": True, "out": out, "chars": n, "ms": int((time.time() - t0) * 1000)}), flush=True)
        except Exception as e:
            print(json.dumps({"ok": False, "error": str(e)[:200]}), flush=True)
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--text", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--speaker", default="eugene")
    ap.add_argument("--hub", default="")
    ap.add_argument("--gain", type=float, default=1.5)
    ap.add_argument("--serve", action="store_true")
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()

    try:
        import torch  # noqa: F401
    except Exception as e:
        print("ERR: torch import: %s" % e)
        return 4

    try:
        model = load_model(args.hub)
    except Exception as e:
        print(json.dumps({"ready": False, "error": "модель: %s" % str(e)[:150]}), flush=True)
        return 5

    model.to("cpu")

    if args.list:
        print("SPEAKERS " + ",".join(model.speakers))
        return 0
    if args.serve:
        return serve(model)

    if not os.path.isfile(args.text):
        print("ERR: text file not found")
        return 2
    try:
        with open(args.text, encoding="utf-8") as f:
            text = f.read()
    except Exception as e:
        print("ERR: read text:", e)
        return 2

    try:
        n = synth(model, text, args.out, args.speaker, args.gain)
    except Exception as e:
        print("ERR: tts:", e)
        return 6
    print("OK %s %d chars -> %s" % (args.speaker, n, args.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
