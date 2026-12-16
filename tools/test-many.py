import importlib.util, os, subprocess, wave, tempfile, time

spec = importlib.util.spec_from_file_location("bait_stt", r"C:\BaitDev\launcher\voice\bait-stt.py")
stt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stt)

home = os.path.expanduser("~")
RU = os.path.join(home, ".config", "opencode", "vosk-model-ru-0.42")
EN = os.path.join(os.environ["LOCALAPPDATA"], "Bait", "voice-runtime", "model-en")

mru = stt.Model(RU)
men = stt.Model(EN)

PS = r"""
param([string]$Out, [string]$Voice, [string]$Text)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice($Voice)
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($Out, $fmt)
$s.Speak($Text)
$s.Dispose()
"""
psfile = os.path.join(tempfile.gettempdir(), "bait-say.ps1")
open(psfile, "w", encoding="utf-8-sig").write(PS)

cases = [
    ("ru", "Microsoft Irina Desktop", "включи радио джаз"),
    ("ru", "Microsoft Irina Desktop", "какая сегодня погода в москве"),
    ("ru", "Microsoft Irina Desktop", "сколько стоит биткоин"),
    ("ru", "Microsoft Irina Desktop", "открой документы ворд"),
    ("en", "Microsoft Zira Desktop", "translate this cat going home"),
    ("en", "Microsoft Zira Desktop", "turn on the radio"),
    ("en", "Microsoft Zira Desktop", "what is the weather in london"),
    ("en", "Microsoft Zira Desktop", "how much is bitcoin"),
]

for lang, voice, text in cases:
    wav = os.path.join(tempfile.gettempdir(), "bait-t.wav")
    subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psfile, "-Out", wav, "-Voice", voice, "-Text", text], check=True)
    wf = wave.open(wav, "rb")
    pcm = wf.readframes(wf.getnframes())
    wf.close()
    ru, cru = stt.recognize(mru, pcm)
    en, cen = stt.recognize(men, pcm)
    picked, conf, pl = stt.pick_language(ru, cru, en, cen)
    print(f"{lang.upper()} {text!r}\n   ru {cru:.2f} {ru!r}\n   en {cen:.2f} {en!r}\n   -> {pl} ({cen - cru:+.2f})\n", flush=True)
