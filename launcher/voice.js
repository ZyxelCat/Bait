// voice.js — голос Байта: распознавание речи (Vosk, свой сервис) и озвучка (Windows SAPI)
//
// Vosk-модель (~2.5 ГБ) грузится около минуты, поэтому держим ОДИН процесс
// bait-stt.py --serve: он загружает модель при старте приложения, а кнопка
// «Голос» только просит его послушать.
const { spawn, execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SPEAK_SCRIPT = path.join(__dirname, "voice", "speak.ps1");
const STT_SCRIPT = path.join(__dirname, "voice", "bait-stt.py");

function pythonArgs(cfg, script, extra) {
  // "py" — лаунчер Windows: ему нужен -3; python.exe такого флага не понимает.
  // -B: не писать __pycache__ рядом с программой (иначе остаётся после удаления).
  const base = /(^|[\\/])py(\.exe)?$/i.test(cfg.pythonExe) ? ["-3", "-B", "-X", "utf8"] : ["-B", "-X", "utf8"];
  return [...base, script, ...extra];
}

// ---------- сервис распознавания ----------
const stt = {
  proc: null,
  ready: false,
  starting: null,
  pending: null, // { resolve, onEvent, timer }
  buffer: "",
  lastError: null,
};

function sttSend(cmd) {
  if (!stt.proc || !stt.proc.stdin.writable) return false;
  try {
    stt.proc.stdin.write(cmd + "\n");
    return true;
  } catch {
    return false;
  }
}

function finishPending(obj) {
  const p = stt.pending;
  if (!p) return;
  stt.pending = null;
  clearTimeout(p.timer);
  const text = String((obj && obj.text) || "").trim();
  if (text) {
    p.onEvent({ type: "done", text });
  } else {
    const e = obj && obj.error ? String(obj.error) : "";
    p.onEvent({ type: "error", text: e ? "не расслышал (" + e.slice(0, 80) + ")" : "ничего не расслышал" });
  }
  p.resolve(text);
}

function sttOnLine(line) {
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  if (j.ready === true) {
    stt.ready = true;
    if (stt.starting) {
      stt.starting.resolve(true);
      stt.starting = null;
    }
    return;
  }
  if (j.ready === false) {
    stt.lastError = j.error || "не загрузилась модель распознавания";
    if (stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
    return;
  }
  if (typeof j.text === "string") finishPending(j);
}

/**
 * Поднимает сервис распознавания (модель грузится в фоне).
 * Возвращает Promise<boolean> — готов ли.
 */
function startServer(cfg, log) {
  if (stt.proc) return Promise.resolve(stt.ready);
  if (stt.starting) return stt.starting.promise;

  let resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  stt.starting = { resolve: resolveFn, promise };

  const script = fs.existsSync(STT_SCRIPT) ? STT_SCRIPT : cfg.sttScript;
  if (!script || !fs.existsSync(script)) {
    if (log) log("распознавание: нет bait-stt.py");
    stt.starting = null;
    resolveFn(false);
    return promise;
  }

  const args = pythonArgs(cfg, script, ["--serve", "--max-seconds", "20", "--silence", "1.5"]);
  if (cfg.sttModel) args.push("--model", cfg.sttModel);
  let proc;
  try {
    proc = spawn(cfg.pythonExe, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    if (log) log("распознавание не запустилось: " + e.message);
    stt.starting = null;
    resolveFn(false);
    return promise;
  }
  stt.proc = proc;
  stt.ready = false;
  stt.buffer = "";

  proc.stdout.on("data", (c) => {
    stt.buffer += c.toString("utf8");
    let idx;
    while ((idx = stt.buffer.indexOf("\n")) >= 0) {
      const line = stt.buffer.slice(0, idx).trim();
      stt.buffer = stt.buffer.slice(idx + 1);
      if (line) sttOnLine(line);
    }
  });
  proc.stderr.on("data", (c) => {
    const s = c.toString("utf8");
    if (log && /ERROR/.test(s)) log("распознавание: " + s.trim().slice(0, 200));
  });
  proc.on("exit", (code) => {
    stt.proc = null;
    stt.ready = false;
    if (stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
    if (stt.pending) {
      const p = stt.pending;
      stt.pending = null;
      clearTimeout(p.timer);
      p.onEvent({ type: "error", text: "распознавание отключилось" });
      p.resolve("");
    }
    if (log) log(`распознавание: процесс вышел (${code})`);
  });

  // страховка: если модель не загрузилась за 3 минуты — не держим вечно
  const guard = setTimeout(() => {
    if (!stt.ready && stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
  }, 180000);
  promise.finally(() => clearTimeout(guard));

  return promise;
}

/**
 * Слушает микрофон до паузы и возвращает текст.
 */
async function listen(cfg, onEvent) {
  if (stt.pending) {
    onEvent({ type: "error", text: "уже слушаю" });
    return "";
  }
  const ok = await startServer(cfg);
  if (!ok) {
    onEvent({ type: "error", text: stt.lastError || "распознавание не готово" });
    return "";
  }
  onEvent({ type: "listening" });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (stt.pending) {
        const p = stt.pending;
        stt.pending = null;
        p.onEvent({ type: "error", text: "слишком долго" });
        p.resolve("");
      }
    }, 35000);
    stt.pending = { resolve, onEvent, timer };
    if (!sttSend("listen")) {
      stt.pending = null;
      clearTimeout(timer);
      onEvent({ type: "error", text: "распознавание не готово" });
      resolve("");
    }
  });
}

function cancelListen() {
  // процесс занят записью: команду отмены не поддерживаем, обрываем его
  if (stt.pending) {
    const p = stt.pending;
    stt.pending = null;
    clearTimeout(p.timer);
    p.resolve("");
    if (stt.proc) {
      try {
        stt.proc.kill();
      } catch {}
    }
  }
}

// ---------- озвучка ----------
let speakProc = null;

function tmpFile(name) {
  return path.join(os.tmpdir(), "bait-" + name + "-" + process.pid);
}

function cleanForSpeech(text) {
  let t = String(text || "");
  t = t.replace(/```[\s\S]*?```/g, " ");
  t = t.replace(/`([^`]*)`/g, "$1");
  t = t.replace(/https?:\/\/\S+/g, " ");
  t = t.replace(/[*_#>]+/g, " ");
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  t = t.replace(/[|]/g, ", ");
  t = t.replace(/\s+/g, " ").trim();
  if (t.length > 700) t = t.slice(0, 700).replace(/\s+\S*$/, "") + "… дальше на экране.";
  return t;
}

function stopSpeak() {
  if (!speakProc) return;
  const pid = speakProc.pid;
  speakProc = null;
  execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => {});
}

function speak(cfg, text, onEvent) {
  const clean = cleanForSpeech(text);
  if (!clean || clean.length < 2) return;
  stopSpeak();

  const file = tmpFile("say") + ".txt";
  try {
    fs.writeFileSync(file, clean, "utf8");
  } catch (e) {
    if (onEvent) onEvent({ type: "error", text: "озвучка: " + e.message });
    return;
  }

  const args = [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-WindowStyle", "Hidden",
    "-File", SPEAK_SCRIPT,
    "-TextFile", file,
    "-VoiceName", cfg.voiceName || "",
    "-Rate", String(cfg.voiceRate || 0),
  ];

  let proc;
  try {
    proc = spawn("powershell", args, { windowsHide: true, stdio: "ignore" });
  } catch (e) {
    if (onEvent) onEvent({ type: "error", text: "озвучка: " + e.message });
    return;
  }
  speakProc = proc;
  if (onEvent) onEvent({ type: "speak_start" });
  proc.on("exit", () => {
    if (speakProc === proc) speakProc = null;
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "speak_end" });
  });
}

function stop() {
  stopSpeak();
  if (stt.proc) {
    sttSend("quit");
    const pid = stt.proc.pid;
    setTimeout(() => {
      if (stt.proc && stt.proc.pid === pid) {
        try {
          stt.proc.kill();
        } catch {}
      }
    }, 1500);
  }
}

module.exports = { listen, cancelListen, speak, stop, stopSpeak, startServer, cleanForSpeech };
