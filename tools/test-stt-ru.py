import json, sys, time, wave, os
from vosk import KaldiRecognizer, Model, SetLogLevel
SetLogLevel(-1)

wav = r"C:\BaitDev\tools\test-ru.wav"
ru = r"C:\BaitDev\voice-runtime\model"
en = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Bait", "voice-runtime", "model-en")

wf = wave.open(wav, "rb")
assert wf.getframerate() == 16000 and wf.getnchannels() == 1, (wf.getframerate(), wf.getnchannels())
pcm = wf.readframes(wf.getnframes())
wf.close()

def rec(path, tag):
    t0 = time.time()
    m = Model(path)
    r = KaldiRecognizer(m, 16000)
    r.SetWords(True)
    r.AcceptWaveform(pcm)
    res = json.loads(r.FinalResult())
    items = res.get("result") or []
    conf = sum(float(i.get("conf") or 0) for i in items) / len(items) if items else 0.0
    print(tag, "text=", repr(res.get("text")), "conf=", round(conf, 3), "time=", round(time.time() - t0, 2), flush=True)

rec(ru, "RU")
if os.path.isdir(en):
    rec(en, "EN")
else:
    print("EN model not found:", en)

