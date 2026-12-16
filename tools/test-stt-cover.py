import json, os, wave, time
from vosk import KaldiRecognizer, Model, SetLogLevel
SetLogLevel(-1)

EN = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Bait", "voice-runtime", "model-en")
RU = r"C:\BaitDev\voice-runtime\model"

mru = Model(RU)
men = Model(EN)

def run(m, wav):
    wf = wave.open(wav, "rb")
    pcm = wf.readframes(wf.getnframes())
    dur = wf.getnframes() / wf.getframerate()
    wf.close()
    t0 = time.time()
    r = KaldiRecognizer(m, 16000)
    r.SetWords(True)
    r.AcceptWaveform(pcm)
    res = json.loads(r.FinalResult())
    dt = time.time() - t0
    items = res.get("result") or []
    conf = sum(float(i.get("conf") or 0) for i in items) / len(items) if items else 0.0
    cover = sum(float(i.get("end", 0)) - float(i.get("start", 0)) for i in items)
    return {"text": res.get("text"), "conf": round(conf, 3), "words": len(items),
            "cover": round(cover / dur, 2) if dur else 0, "dur": round(dur, 1), "rt": round(dt, 2)}

for wav in [r"C:\BaitDev\tools\test-en.wav", r"C:\BaitDev\tools\test-ru.wav"]:
    print(os.path.basename(wav))
    print("  RU", run(mru, wav))
    print("  EN", run(men, wav))
