// main.js - точка входа Bait.exe (Electron)
const { app, BrowserWindow, ipcMain, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const { config, ensureDirs } = require("./config");
const { Engine } = require("./engine");
const agent = require("./agent");
const voice = require("./voice");
const { download } = require("./download");

let win = null;
let engine = null;
let restartCount = 0;
const state = { step: "boot", text: "запускаюсь", port: null, proxyPort: null, log: [] };

// один экземпляр на пользователя
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function push(patch) {
  Object.assign(state, patch);
  if (win && !win.isDestroyed()) win.webContents.send("bait:state", publicState());
}

function pushLog(line) {
  state.log.push(line);
  if (state.log.length > 300) state.log.shift();
  if (win && !win.isDestroyed()) win.webContents.send("bait:log", line);
}

function publicState() {
  const { log, ...rest } = state;
  return rest;
}

function createWindow() {
  win = new BrowserWindow({
    width: 900,
    height: 620,
    minWidth: 620,
    minHeight: 420,
    backgroundColor: "#14161a",
    title: "Байт",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "ui", "index.html"));
  win.once("ready-to-show", () => {
    win.show();
    win.webContents.send("bait:state", publicState());
  });
}

async function boot() {
  ensureDirs();
  engine = new Engine(config, {
    status: (s) => push({ step: s.step, text: s.text }),
    log: (l) => pushLog(l),
    crash: (c) => onCrash(c),
  });

  try {
    push({ step: "engine", text: "проверяю модель" });
    await ensureModel();
    // распознавание речи грузит Vosk-модель около минуты — пусть греется фоном
    voice.startServer(config, (l) => pushLog(l));
    push({ step: "engine", text: "ищу свободный порт" });
    const port = await engine.startEngine();
    push({ port });
    await engine.warmup();
    const proxyPort = await engine.startProxy();
    push({ proxyPort });
    push({ step: "ready", text: "готов" });
    pushLog(`[${new Date().toISOString().slice(11, 19)}] Байт готов: движок ${port}, прокси ${proxyPort}`);
  } catch (err) {
    push({ step: "error", text: String(err.message || err) });
    pushLog("ОШИБКА: " + String(err.message || err));
  }
}

async function onCrash(c) {
  pushLog(`[crash] ${c.who} code=${c.code}`);
  if (restartCount >= 3) {
    push({ step: "error", text: `процесс ${c.who} падает повторно, смотри лог` });
    return;
  }
  restartCount++;
  push({ step: "restart", text: `перезапускаю ${c.who} (${restartCount}/3)` });
  await new Promise((r) => setTimeout(r, 2000));
  if (engine) await engine.stop();
  await boot();
}

ipcMain.handle("bait:get-state", () => ({ ...publicState(), log: state.log.slice(-120) }));
ipcMain.handle("bait:open-log", () => shell.openPath(config.logsDir));
// ссылки из ответов открываем в обычном браузере, а не внутри окна чата
ipcMain.handle("bait:open-url", (_e, url) => {
  const u = String(url || "").trim();
  if (/^https?:\/\//i.test(u)) shell.openExternal(u);
  return true;
});

// ---------- модель ----------
const MIN_MODEL_BYTES = 300 * 1024 * 1024; // меньше — файл битый или недокачан

function fmtMb(bytes) {
  return (bytes / 1024 / 1024).toFixed(0) + " МБ";
}

async function ensureModel() {
  try {
    const st = fs.existsSync(config.modelPath) ? fs.statSync(config.modelPath) : null;
    if (st && st.size >= MIN_MODEL_BYTES) return;
    if (st) pushLog(`файл модели слишком маленький (${fmtMb(st.size)}), качаю заново`);
  } catch (e) {
    pushLog("проверка модели: " + e.message);
  }

  push({ step: "download", text: "скачиваю модель (это один раз)", pct: 0, mbps: 0 });
  pushLog("скачиваю модель: " + config.modelUrl);
  await download(config.modelUrl, config.modelPath, ({ got, total, pct, speed }) => {
    push({
      step: "download",
      text: `скачиваю модель ${pct.toFixed(0)}%`,
      pct,
      mbps: speed / 1024 / 1024,
      gotText: total ? `${fmtMb(got)} из ${fmtMb(total)}` : fmtMb(got),
    });
  });
  const size = fs.statSync(config.modelPath).size;
  if (size < MIN_MODEL_BYTES) throw new Error("модель скачалась не полностью (" + fmtMb(size) + ")");
  pushLog(`модель готова: ${fmtMb(size)}`);
  push({ pct: 100 });
}

// ---------- чат ----------
let history = [];
let busy = false;
let aborter = null;
const settings = loadSettings();

function loadSettings() {
  const base = { voiceOn: false, voiceName: config.voiceName, voiceRate: config.voiceRate };
  try {
    const raw = fs.readFileSync(config.settingsPath, "utf8");
    return { ...base, ...JSON.parse(raw) };
  } catch {
    return base;
  }
}

function saveSettings() {
  try {
    fs.writeFileSync(config.settingsPath, JSON.stringify(settings, null, 2), "utf8");
  } catch (e) {
    pushLog("настройки не сохранились: " + e.message);
  }
}

function lastAnswer() {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === "assistant" && m.content && !m.tool_calls) return m.content;
    if (m.role === "assistant" && m.content && !(m.tool_calls || []).length) return m.content;
  }
  return "";
}

function sendChat(e, ev) {
  if (!e.sender.isDestroyed()) e.sender.send("bait:chat-event", ev);
}

ipcMain.on("bait:chat", async (e, text) => {
  const clean = String(text || "").trim();
  if (!clean || busy) return;
  if (state.step !== "ready") {
    sendChat(e, { type: "error", text: "движок ещё не готов, подожди немного" });
    return;
  }
  busy = true;
  aborter = new AbortController();
  sendChat(e, { type: "busy", value: true });
  sendChat(e, { type: "user", text: clean });
  history.push({ role: "user", content: clean });
  try {
    history = await agent.chat({
      port: state.port,
      model: config.modelAlias,
      history,
      ctx: { dataRoot: config.dataRoot },
      onEvent: (ev) => sendChat(e, ev),
      signal: aborter.signal,
    });
    sendChat(e, { type: "done" });
    if (settings.voiceOn) {
      const answer = lastAnswer();
      if (answer) voice.speak({ ...config, ...settings }, answer, (ev) => sendChat(e, ev));
    }
  } catch (err) {
    const msg = String(err.message || err);
    sendChat(e, { type: "error", text: msg === "остановлено" ? "остановлено" : msg });
    sendChat(e, { type: "done" });
  } finally {
    busy = false;
    aborter = null;
    sendChat(e, { type: "busy", value: false });
  }
});

ipcMain.on("bait:stop", () => {
  if (aborter) aborter.abort();
  voice.stopSpeak();
});

// ---------- голос ----------
ipcMain.handle("bait:voice-listen", async (e) => {
  if (state.step !== "ready") return { ok: false, text: "", error: "движок ещё не готов" };
  if (busy) return { ok: false, text: "", error: "подожди, я ещё отвечаю" };
  const text = await voice.listen(config, (ev) => sendChat(e, { ...ev, type: "voice", kind: ev.type }));
  return { ok: !!text, text, error: text ? null : "не расслышал" };
});

ipcMain.handle("bait:voice-cancel", () => {
  voice.cancelListen();
  return true;
});

ipcMain.handle("bait:voice-stop", () => {
  voice.stopSpeak();
  return true;
});

ipcMain.handle("bait:voice-speak", (e, text) => {
  voice.speak({ ...config, ...settings }, String(text || ""), (ev) => sendChat(e, ev));
  return true;
});

ipcMain.handle("bait:voices", () => voice.voiceChoices());

ipcMain.handle("bait:settings-get", () => ({ voiceOn: settings.voiceOn, voiceName: settings.voiceName, voiceRate: settings.voiceRate }));

ipcMain.handle("bait:settings-set", (_e, patch) => {
  if (patch && typeof patch === "object") {
    if (typeof patch.voiceOn === "boolean") settings.voiceOn = patch.voiceOn;
    if (typeof patch.voiceName === "string") settings.voiceName = patch.voiceName;
    if (Number.isFinite(patch.voiceRate)) settings.voiceRate = Math.max(-10, Math.min(10, patch.voiceRate));
    saveSettings();
  }
  return { voiceOn: settings.voiceOn, voiceName: settings.voiceName, voiceRate: settings.voiceRate };
});

ipcMain.handle("bait:new-chat", () => {
  history = [];
  return true;
});

ipcMain.handle("bait:restart", async () => {
  restartCount = 0;
  if (engine) await engine.stop();
  await boot();
});
ipcMain.handle("bait:quit", async () => {
  await shutdown();
  app.quit();
});

async function shutdown() {
  try {
    voice.stop();
  } catch {}
  try {
    if (engine) await engine.stop();
  } catch {}
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  boot();
});

app.on("window-all-closed", async () => {
  await shutdown();
  app.quit();
});

app.on("before-quit", async (e) => {
  if (!app.__baitStopped) {
    e.preventDefault();
    app.__baitStopped = true;
    await shutdown();
    app.quit();
  }
});
