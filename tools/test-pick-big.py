import importlib.util, os, sys, wave, json, time

spec = importlib.util.spec_from_file_location("bait_stt", r"C:\BaitDev\launcher\voice\bait-stt.py")
stt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stt)

EN = os.path.join(os.environ["LOCALAPPDATA"], "Bait", "voice-runtime", "model-en")
RU = r"C:\BaitDev\voice-runtime\model"

mru = stt.Model(RU)
men = stt.Model(EN)

for wav in [r"C:\BaitDev\tools\test-en.wav", r"C:\BaitDev\tools\test-ru.wav"]:
    wf = wave.open(wav, "rb")
    pcm = wf.readframes(wf.getnframes())
    wf.close()
    t0 = time.time()
    ru, cru = stt.recognize(mru, pcm)
    en, cen = stt.recognize(men, pcm)
    text, conf, lang = stt.pick_language(ru, cru, en, cen)
    print(os.path.basename(wav), "->", lang, repr(text), "conf", round(conf, 2), "| ru", repr(ru), round(cru, 2), "| en", repr(en), round(cen, 2), "|", round(time.time() - t0, 2), "s")

