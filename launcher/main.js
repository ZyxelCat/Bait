// main.js - точка входа Bait.exe (Electron)
const { app, BrowserWindow, ipcMain, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const { config, ensureDirs } = require("./config");
const { Engine } = require("./engine");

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
