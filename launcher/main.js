// main.js - точка входа Bait.exe (Electron)
const { app, BrowserWindow, ipcMain, shell, Menu, dialog, clipboard } = require("electron");
const path = require("path");
const fs = require("fs");
const { config, ensureDirs } = require("./config");
const { Engine } = require("./engine");
const agent = require("./agent");
const voice = require("./voice");
const sessions = require("./sessions").create(path.join(config.dataRoot, "bait-sessions.json"));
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

function windowStatePath() {
  return path.join(config.dataRoot, "window.json");
}

function savedBounds() {
  try {
    const j = JSON.parse(fs.readFileSync(windowStatePath(), "utf8"));
    if (j && Number(j.width) > 400 && Number(j.height) > 300) {
      return {
        width: Math.round(j.width),
        height: Math.round(j.height),
        x: Number.isFinite(j.x) ? Math.round(j.x) : undefined,
        y: Number.isFinite(j.y) ? Math.round(j.y) : undefined,
        maximized: !!j.maximized,
      };
    }
  } catch {}
  return null;
}

function saveBounds() {
  if (!win || win.isDestroyed()) return;
  try {
    const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(config.dataRoot, { recursive: true });
    fs.writeFileSync(
      windowStatePath(),
      JSON.stringify({ ...b, maximized: win.isMaximized() }),
      "utf8",
    );
  } catch {}
}

function createWindow() {
  const saved = savedBounds();
  win = new BrowserWindow({
    width: saved ? saved.width : 900,
    height: saved ? saved.height : 620,
    x: saved ? saved.x : undefined,
    y: saved ? saved.y : undefined,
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
  if (saved && saved.maximized) win.maximize();
  let saveTimer = null;
  const queueSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveBounds, 800);
  };
  win.on("resize", queueSave);
  win.on("move", queueSave);
  win.on("close", () => {
    clearTimeout(saveTimer);
    saveBounds();
  });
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
let history = sessions.history(sessions.current().id);
let busy = false;
let aborter = null;
const settings = loadSettings();

function loadSettings() {
  const base = {
    voiceOn: false,
    voiceName: config.voiceName,
    voiceRate: config.voiceRate,
    fontSize: 14,
    updateFeed: "",
  };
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
  sessions.noteUser(clean);
  try {
    history = await agent.chat({
      port: state.port,
      model: config.modelAlias,
      history,
      ctx: { dataRoot: config.dataRoot },
      onEvent: (ev) => sendChat(e, ev),
      signal: aborter.signal,
    });
    sessions.setHistory(history);
    sendChat(e, { type: "done" });
    if (settings.voiceOn) {
      const answer = lastAnswer();
      if (answer) {
        sendChat(e, { type: "speak_end" });
        voice.stopSpeak();
        voice.speak({ ...config, ...settings }, answer, (ev) => sendChat(e, ev));
      }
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
  // новая озвучка забирает звук у прежней: сообщаем окну, что прошлая закончилась,
  // иначе кнопка залипает в «говорю…»
  sendChat(e, { type: "speak_end" });
  voice.stopSpeak();
  voice.speak({ ...config, ...settings }, String(text || ""), (ev) => sendChat(e, ev));
  return true;
});

ipcMain.handle("bait:voices", () => voice.voiceChoices());

ipcMain.handle("bait:settings-get", () => ({
  voiceOn: settings.voiceOn,
  voiceName: settings.voiceName,
  voiceRate: settings.voiceRate,
  fontSize: settings.fontSize,
  updateFeed: settings.updateFeed,
}));

ipcMain.handle("bait:settings-set", (_e, patch) => {
  if (patch && typeof patch === "object") {
    if (typeof patch.voiceOn === "boolean") settings.voiceOn = patch.voiceOn;
    if (typeof patch.voiceName === "string") settings.voiceName = patch.voiceName;
    if (Number.isFinite(patch.voiceRate)) settings.voiceRate = Math.max(-10, Math.min(10, patch.voiceRate));
    if (Number.isFinite(patch.fontSize)) settings.fontSize = Math.max(11, Math.min(22, Math.round(patch.fontSize)));
    if (typeof patch.updateFeed === "string") settings.updateFeed = patch.updateFeed.trim().slice(0, 500);
    saveSettings();
  }
  return {
    voiceOn: settings.voiceOn,
    voiceName: settings.voiceName,
    voiceRate: settings.voiceRate,
    fontSize: settings.fontSize,
    updateFeed: settings.updateFeed,
  };
});

ipcMain.handle("bait:new-chat", () => {
  history = [];
  sessions.startNew();
  return true;
});

// ---------- обновления ----------
const APP_VERSION = app.getVersion();

function parseVer(v) {
  return String(v || "")
    .replace(/^v/i, "")
    .split(".")
    .map((x) => parseInt(x, 10) || 0);
}

function isNewer(a, b) {
  const A = parseVer(a);
  const B = parseVer(b);
  for (let i = 0; i < 3; i++) {
    if ((A[i] || 0) > (B[i] || 0)) return true;
    if ((A[i] || 0) < (B[i] || 0)) return false;
  }
  return false;
}

async function readFeed(src) {
  const u = String(src || "").trim();
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) {
    const res = await fetch(u, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  }
  const file = u.replace(/^file:\/\//i, "");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function checkUpdates() {
  const feed = settings.updateFeed || "";
  if (!feed) return { current: APP_VERSION, available: false, reason: "источник обновлений не задан" };
  try {
    const j = await readFeed(feed);
    if (!j || !j.version) return { current: APP_VERSION, available: false, reason: "в источнике нет поля version" };
    return {
      current: APP_VERSION,
      latest: String(j.version),
      available: isNewer(j.version, APP_VERSION),
      url: String(j.url || ""),
      notes: String(j.notes || ""),
      sha256: String(j.sha256 || ""),
    };
  } catch (e) {
    return { current: APP_VERSION, available: false, error: String(e.message || e) };
  }
}

ipcMain.handle("bait:update-check", () => checkUpdates());
ipcMain.handle("bait:update-version", () => APP_VERSION);

ipcMain.handle("bait:update-open", (_e, url) => {
  const u = String(url || "").trim();
  if (/^https?:\/\//i.test(u)) {
    shell.openExternal(u);
    return { ok: true };
  }
  return { ok: false, error: "ссылка должна начинаться с http" };
});

// ---------- история бесед ----------
ipcMain.handle("bait:sessions-list", () => sessions.list());

ipcMain.handle("bait:sessions-current", () => ({ id: sessions.current().id, messages: sessions.visible(history) }));

ipcMain.handle("bait:session-open", (_e, id) => {
  if (busy) return { ok: false, error: "подожди, я ещё отвечаю" };
  const messages = sessions.open(String(id || ""));
  history = messages;
  return { ok: true, messages: sessions.visible(messages) };
});

ipcMain.handle("bait:session-delete", (_e, id) => {
  sessions.remove(String(id || ""));
  history = sessions.history(sessions.current().id);
  return { ok: true, list: sessions.list() };
});

ipcMain.handle("bait:sessions-search", (_e, query) => sessions.search(String(query || "")));

ipcMain.handle("bait:session-export", async (_e, id) => {
  const sid = String(id || "") || sessions.current().id;
  const md = sessions.toMarkdown(sid);
  const safe = (sessions.list().find((s) => s.id === sid)?.title || "беседа")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .trim()
    .slice(0, 60) || "беседа";
  const res = await dialog.showSaveDialog(win, {
    title: "Сохранить беседу",
    defaultPath: path.join(app.getPath("documents"), safe + ".md"),
    filters: [
      { name: "Markdown", extensions: ["md"] },
      { name: "Текст", extensions: ["txt"] },
    ],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(res.filePath, md, "utf8");
    return { ok: true, path: res.filePath };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

ipcMain.handle("bait:clipboard-write", (_e, text) => {
  clipboard.writeText(String(text || ""));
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
