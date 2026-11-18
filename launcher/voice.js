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
const VOICES_SCRIPT = path.join(__dirname, "voice", "voices.ps1");
const PLAY_SCRIPT = path.join(__dirname, "voice", "play.ps1");
const SILERO_SCRIPT = path.join(__dirname, "voice", "silero_speak.py");
const STT_SCRIPT = path.join(__dirname, "voice", "bait-stt.py");

// На «чистой» машине PATH может быть урезан, и spawn("powershell") падает с ENOENT.
// Поэтому берём системные программы по полному пути.
const SYSTEM_ROOT = process.env.SystemRoot || "C:\\Windows";
const SYS32 = path.join(SYSTEM_ROOT, "System32");

function sysExe(rel, fallback) {
  const full = path.join(SYS32, rel);
  return fs.existsSync(full) ? full : fallback;
}

const PS_EXE = sysExe(path.join("WindowsPowerShell", "v1.0", "powershell.exe"), "powershell");
const TASKKILL = sysExe("taskkill.exe", "taskkill");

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

  proc.on("error", (e) => {
    if (log) log("распознавание не запустилось: " + e.message);
    stt.proc = null;
    stt.ready = false;
    if (stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
  });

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
let speakJobs = new Set();
let speakGen = 0;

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

// ---------- числа словами (нейроголос Silero не читает цифры) ----------
const RU_ONES_M = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const RU_ONES_F = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const RU_TEENS = [
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
];
const RU_TENS = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const RU_HUNDREDS = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];
const RU_MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

function triad(n, female) {
  const out = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) out.push(RU_HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    out.push(RU_TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) out.push(RU_TENS[t]);
    if (o) out.push((female ? RU_ONES_F : RU_ONES_M)[o]);
  }
  return out.join(" ");
}

function numToWords(n) {
  const neg = n < 0;
  let v = Math.abs(Math.floor(n));
  if (v === 0) return "ноль";
  if (v >= 1e12) return String(n);
  const out = [];
  const groups = [
    { size: 1e9, names: ["миллиард", "миллиарда", "миллиардов"], female: false },
    { size: 1e6, names: ["миллион", "миллиона", "миллионов"], female: false },
    { size: 1e3, names: ["тысяча", "тысячи", "тысяч"], female: true },
  ];
  for (const g of groups) {
    const k = Math.floor(v / g.size);
    v %= g.size;
    if (!k) continue;
    out.push((triad(k, g.female) + " " + plural(k, g.names[0], g.names[1], g.names[2])).trim());
  }
  if (v) out.push(triad(v, false));
  const words = out.join(" ").replace(/\s+/g, " ").trim();
  return neg ? "минус " + words : words;
}

function numWordsSmart(raw) {
  const s = String(raw).replace(/\s/g, "").replace(",", ".");
  const n = Number(s);
  if (!isFinite(n) || Math.abs(n) >= 1e12) return String(raw);
  if (Number.isInteger(n)) return numToWords(n);
  const parts = s.split(".");
  const frac = (parts[1] || "").split("").map((d) => numToWords(Number(d))).join(" ");
  return numToWords(Number(parts[0])) + " запятая " + frac;
}

/**
 * Переводит цифры, время, проценты и даты в слова: нейроголос Silero цифры не читает.
 */
function numbersToWords(text) {
  let t = String(text || "");
  // даты дд.мм.гггг
  t = t.replace(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g, (m, d, mo, y) => {
    const mi = Number(mo);
    if (mi < 1 || mi > 12) return m;
    return " " + d + " " + RU_MONTHS[mi - 1] + " " + y + " ";
  });
  // даты гггг-мм-дд
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => {
    const mi = Number(mo);
    if (mi < 1 || mi > 12) return m;
    return " " + Number(d) + " " + RU_MONTHS[mi - 1] + " " + y + " ";
  });
  // разряды: «1 107 409», «63,000» — убираем разделители, оставляем целое число
  t = t.replace(/\b\d{1,3}(?:[ \u00a0]\d{3})+\b/g, (m) => m.replace(/[ \u00a0]/g, ""));
  t = t.replace(/\b\d{1,3}(?:,\d{3})+\b/g, (m) => m.replace(/,/g, ""));
  // знаки валют: «$63000» → «63000 долларов», «1 107 ₽» → «1 107 рублей»
  const NUM = "(\\d+(?:[.,]\\d+)?)";
  const CUR = [
    ["\\$", "долларов"],
    ["€", "евро"],
    ["₽", "рублей"],
    ["£", "фунтов"],
    ["¥", "иен"],
  ];
  for (const [sym, word] of CUR) {
    t = t.replace(new RegExp(sym + "\\s*" + NUM, "g"), (m, num) => " " + num + " " + word + " ");
    t = t.replace(new RegExp(NUM + "\\s*" + sym, "g"), (m, num) => " " + num + " " + word + " ");
  }
  t = t.replace(/[₴₸₼₩₹]/g, " ");
  t = t.replace(/[$€₽£¥]/g, " ");
  // время чч:мм[:сс]
  t = t.replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (m, h, mi, s) => {
    let out = numToWords(Number(h)) + " " + numToWords(Number(mi));
    if (s) out += " " + numToWords(Number(s));
    return " " + out + " ";
  });
  // проценты
  t = t.replace(/(-?\d+(?:[.,]\d+)?)\s*%/g, (m, num) => {
    const n = Number(String(num).replace(",", "."));
    const words = numWordsSmart(num);
    const p = Number.isInteger(n) ? plural(n, "процент", "процента", "процентов") : "процента";
    return " " + words + " " + p + " ";
  });
  // обычные числа
  t = t.replace(/-?\d+(?:[.,]\d+)?/g, (m) => " " + numWordsSmart(m) + " ");
  // лишние символы
  t = t.replace(/[№#]/g, " ");
  t = t.replace(/\+/g, " плюс ");
  t = t.replace(/[()\[\]]/g, " ");
  t = t.replace(/\s+([,.;:!?])/g, "$1");
  return t.replace(/\s+/g, " ").trim();
}

/**
 * Список системных голосов SAPI (для выбора в окне).
 */
function listVoices() {
  return new Promise((resolve) => {
    const script = fs.existsSync(VOICES_SCRIPT) ? VOICES_SCRIPT : "";
    if (!script) return resolve([]);
    execFile(
      PS_EXE,
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script],
      { windowsHide: true, timeout: 20000, encoding: "utf8" },
      (err, stdout) => {
        if (err) return resolve([]);
        try {
          const j = JSON.parse(String(stdout || "").trim());
          const list = Array.isArray(j) ? j : [j];
          resolve(list.map((x) => String(x)).filter(Boolean));
        } catch {
          resolve([]);
        }
      },
    );
  });
}

function stopSpeak() {
  speakGen++;
  for (const p of speakJobs) {
    try {
      execFile(TASKKILL, ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true }, () => {});
    } catch {}
  }
  speakJobs.clear();
}

function speak(cfg, text, onEvent) {
  const clean = cleanForSpeech(text);
  if (!clean || clean.length < 2) return;
  stopSpeak();
  const gen = speakGen;
  const who = String(cfg.voiceName || "");
  if (who.startsWith("silero:")) return speakSilero(cfg, who.slice(7), clean, onEvent, gen);
  return speakSapi(cfg, clean, onEvent);
}

function speakSapi(cfg, clean, onEvent) {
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
    proc = spawn(PS_EXE, args, { windowsHide: true, stdio: "ignore" });
  } catch (e) {
    if (onEvent) onEvent({ type: "error", text: "озвучка: " + e.message });
    return;
  }
  speakJobs.add(proc);
  if (onEvent) onEvent({ type: "speak_start" });
  proc.on("error", (e) => {
    speakJobs.delete(proc);
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "error", text: "озвучка не запустилась: " + e.message });
    if (onEvent) onEvent({ type: "speak_end" });
  });
  proc.on("exit", () => {
    speakJobs.delete(proc);
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "speak_end" });
  });
}

// ---------- нейроголос Silero (сервис на своём Python + torch) ----------
const silero = {
  proc: null,
  ready: false,
  starting: null,
  buffer: "",
  pending: null,
  speakers: [],
};

function sileroHub(cfg) {
  const root = cfg.voiceRuntime || path.join(__dirname, "..", "voice-runtime");
  const p = path.join(root, "silero", "hub");
  return fs.existsSync(p) ? p : "";
}

function sileroOnLine(line) {
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  if (j.ready === true) {
    silero.ready = true;
    silero.speakers = Array.isArray(j.speakers) ? j.speakers : [];
    if (silero.starting) {
      silero.starting.resolve(true);
      silero.starting = null;
    }
    return;
  }
  if (j.ready === false) {
    if (silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
    return;
  }
  const p = silero.pending;
  if (p) {
    silero.pending = null;
    clearTimeout(p.timer);
    p.resolve(j);
  }
}

function startSilero(cfg) {
  if (silero.proc) return Promise.resolve(silero.ready);
  if (silero.starting) return silero.starting.promise;

  let resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  silero.starting = { resolve: resolveFn, promise };

  if (!fs.existsSync(SILERO_SCRIPT)) {
    silero.starting = null;
    resolveFn(false);
    return promise;
  }

  const extra = ["--serve"];
  const hub = sileroHub(cfg);
  if (hub) extra.push("--hub", hub);

  let proc;
  try {
    proc = spawn(cfg.pythonExe, pythonArgs(cfg, SILERO_SCRIPT, extra), { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  } catch {
    silero.starting = null;
    resolveFn(false);
    return promise;
  }
  silero.proc = proc;
  silero.ready = false;
  silero.buffer = "";

  proc.on("error", () => {
    silero.proc = null;
    silero.ready = false;
    if (silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
  });

  proc.stdout.on("data", (c) => {
    silero.buffer += c.toString("utf8");
    let idx;
    while ((idx = silero.buffer.indexOf("\n")) >= 0) {
      const line = silero.buffer.slice(0, idx).trim();
      silero.buffer = silero.buffer.slice(idx + 1);
      if (line) sileroOnLine(line);
    }
  });
  proc.stderr.on("data", () => {});
  proc.on("exit", () => {
    silero.proc = null;
    silero.ready = false;
    silero.speakers = [];
    if (silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
    const p = silero.pending;
    if (p) {
      silero.pending = null;
      clearTimeout(p.timer);
      p.resolve(null);
    }
  });

  const guard = setTimeout(() => {
    if (!silero.ready && silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
  }, 90000);
  promise.finally(() => clearTimeout(guard));

  return promise;
}

function sileroSay(cfg, text, speaker) {
  return startSilero(cfg).then((ok) => {
    if (!ok || !silero.proc) return null;
    const out = tmpFile("tts-" + Date.now()) + ".wav";
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (silero.pending) {
          silero.pending = null;
          resolve(null);
        }
      }, 90000);
      silero.pending = {
        timer,
        resolve: (j) => resolve(j && j.ok ? out : null),
      };
      try {
        silero.proc.stdin.write(JSON.stringify({ text, out, speaker }) + "\n");
      } catch {
        silero.pending = null;
        clearTimeout(timer);
        resolve(null);
      }
    });
  });
}

async function speakSilero(cfg, speaker, clean, onEvent, gen) {
  if (onEvent) onEvent({ type: "speak_start" });
  // Silero не читает цифры («12:34» вообще даёт пустой wav) — переводим их в слова
  const sayText = numbersToWords(clean) || clean;
  let wav = null;
  try {
    wav = await sileroSay(cfg, sayText, speaker);
  } catch {
    wav = null;
  }
  if (gen !== speakGen) {
    if (wav) {
      try {
        fs.unlinkSync(wav);
      } catch {}
    }
    return; // озвучку отменили
  }
  if (!wav) {
    if (onEvent) onEvent({ type: "speak_end" });
    // нейроголос не смог — читаем системным, чтобы ответ не остался без звука
    speakSapi(cfg, clean, onEvent);
    return;
  }
  playWav(wav, onEvent);
}

function playWav(file, onEvent) {
  let proc;
  try {
    proc = spawn(
      PS_EXE,
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", PLAY_SCRIPT, "-Path", file],
      { windowsHide: true, stdio: "ignore" },
    );
  } catch {
    if (onEvent) onEvent({ type: "speak_end" });
    return;
  }
  speakJobs.add(proc);
  proc.on("error", () => {
    speakJobs.delete(proc);
    if (onEvent) onEvent({ type: "speak_end" });
  });
  proc.on("exit", () => {
    speakJobs.delete(proc);
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "speak_end" });
  });
}

// ---------- список голосов для окна ----------
const SILERO_CHOICES = [
  { value: "silero:eugene", title: "Евгений (нейро)" },
  { value: "silero:aidar", title: "Айдар (нейро)" },
  { value: "silero:baya", title: "Бая (нейро)" },
  { value: "silero:kseniya", title: "Ксения (нейро)" },
];

async function voiceChoices() {
  const system = await listVoices();
  const out = SILERO_CHOICES.slice();
  for (const name of system) out.push({ value: name, title: name });
  return out;
}

function stop() {
  stopSpeak();
  if (silero.proc) {
    try {
      silero.proc.stdin.write(JSON.stringify({ quit: true }) + "\n");
    } catch {}
    const pid = silero.proc.pid;
    setTimeout(() => {
      if (silero.proc && silero.proc.pid === pid) {
        try {
          silero.proc.kill();
        } catch {}
      }
    }, 1500);
  }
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

module.exports = {
  listen,
  cancelListen,
  speak,
  stop,
  stopSpeak,
  startServer,
  cleanForSpeech,
  listVoices,
  voiceChoices,
  numbersToWords,
};
