// main.js - точка входа Bait.exe (Electron)
const { app, BrowserWindow, ipcMain, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const { config, ensureDirs } = require("./config");
const { Engine } = require("./engine");
const agent = require("./agent");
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
