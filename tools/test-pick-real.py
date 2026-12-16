import importlib.util, os, wave, time

spec = importlib.util.spec_from_file_location("bait_stt", r"C:\BaitDev\launcher\voice\bait-stt.py")
stt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stt)

home = os.path.expanduser("~")
RU = os.path.join(home, ".config", "opencode", "vosk-model-ru-0.42")
EN = os.path.join(os.environ["LOCALAPPDATA"], "Bait", "voice-runtime", "model-en")
print("RU", RU, os.path.isdir(RU), "EN", EN, os.path.isdir(EN), flush=True)

mru = stt.Model(RU)
men = stt.Model(EN)

for wav in [r"C:\BaitDev\tools\test-en.wav", r"C:\BaitDev\tools\test-ru.wav"]:
    wf = wave.open(wav, "rb")
    pcm = wf.readframes(wf.getnframes())
    wf.close()
    ru, cru = stt.recognize(mru, pcm)
    en, cen = stt.recognize(men, pcm)
    print(os.path.basename(wav), "| ru", round(cru, 3), repr(ru), "| en", round(cen, 3), repr(en), flush=True)
