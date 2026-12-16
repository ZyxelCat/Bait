import json, os, subprocess, sys, time

root = os.path.join(os.environ["LOCALAPPDATA"], "Bait")
py = os.path.join(root, "voice-runtime", "python.exe")
script = os.path.join(root, "resources", "app", "launcher", "voice", "bait-stt.py")
model = os.path.join(root, "voice-runtime", "model")
model_en = os.path.join(root, "voice-runtime", "model-en")

p = subprocess.Popen(
    [py, "-B", "-X", "utf8", script, "--serve", "--max-seconds", "20", "--silence", "1.5", "--model", model, "--model-en", model_en],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", bufsize=1,
)

t0 = time.time()
ready_at = None
while True:
    line = p.stdout.readline()
    if not line:
        print("процесс закрылся без ready", flush=True)
        sys.exit(1)
    print("line:", line.strip(), flush=True)
    try:
        j = json.loads(line)
    except Exception:
        continue
    if j.get("ready") is True:
        ready_at = time.time()
        break

p.stdin.write("listen\n")
p.stdin.flush()
t_send = time.time()

# параллельно смотрим, сколько памяти/CPU, и через 5 с проверяем, что процесс жив
while True:
    line = p.stdout.readline()
    if not line:
        print("процесс умер после listen", flush=True)
        break
    print("after %.1f s: %s" % (time.time() - t_send, line.strip()), flush=True)
    try:
        j = json.loads(line)
    except Exception:
        continue
    if "text" in j:
        print("ответ через %.1f с" % (time.time() - t_send), flush=True)
        break

p.stdin.write("quit\n")
p.stdin.flush()
try:
    p.wait(timeout=10)
except Exception:
    p.kill()
