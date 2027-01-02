// main.js - точка входа Bait.exe (Electron)
const { app, BrowserWindow, ipcMain, shell, Menu, dialog, clipboard, Tray, nativeImage, globalShortcut } = require("electron");
// звонок будильника должен звучать, даже если окно не трогали
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
const path = require("path");const fs = require("fs");
const os = require("os");
const http = require("http");
const https = require("https");
const { spawn } = require("child_process");
const { config, ensureDirs } = require("./config");
const { Engine, httpPostJson } = require("./engine");
const agent = require("./agent");
const voice = require("./voice");
const sessions = require("./sessions").create(path.join(config.dataRoot, "bait-sessions.json"));
const { download } = require("./download");
const { create: createComponents } = require("./components");
const COMPONENTS = require("./components.json");
const updates = require("./updates");
const radio = require("./radio");
const songs = require("./songs");
const alarms = require("./alarms");
const weather = require("./tools/weather");
const weatherMap = require("./weather-map");
const files = require("./files");
// музыка: индекс своей папки лежит рядом с настройками (в установленном Байте — data)
const music = songs.create({ dataDir: path.dirname(config.settingsPath) });
// будильники и напоминания хранятся рядом с настройками
const alarmStore = alarms.create({ dataDir: path.dirname(config.settingsPath) });

let win = null;
let mapWin = null;
let engine = null;
let comps = null;
let restartCount = 0;
const state = { step: "boot", text: "запускаюсь", port: null, proxyPort: null, extra: null, log: [] };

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
  // запуск из автозагрузки: окно не показываем, Байт живёт в трее
  const hiddenStart = process.argv.includes("--hidden");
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
  // Без меню (Menu.setApplicationMenu(null)) в Electron не работают Ctrl+C / Ctrl+V / Ctrl+X /
  // Ctrl+A / Ctrl+Z — из буфера обмена ничего не вставить. Обрабатываем сочетания сами.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const wc = win.webContents;
    const ctrl = input.control || input.meta;
    const key = String(input.key || "").toLowerCase();
    if (ctrl && !input.alt) {
      const map = { c: "copy", v: "paste", x: "cut", a: "selectAll", z: input.shift ? "redo" : "undo", y: "redo" };
      const cmd = map[key];
      if (cmd && typeof wc[cmd] === "function") {
        event.preventDefault();
        wc[cmd]();
        return;
      }
    }
    if (input.shift && key === "insert") {
      event.preventDefault();
      wc.paste();
    } else if (ctrl && key === "insert") {
      event.preventDefault();
      wc.copy();
    }
  });
  win.loadFile(path.join(__dirname, "ui", "index.html"));
  if (saved && saved.maximized) win.maximize();
  let saveTimer = null;
  const queueSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveBounds, 800);
  };
  win.on("resize", queueSave);
  win.on("move", queueSave);
  win.on("close", (e) => {
    clearTimeout(saveTimer);
    saveBounds();
    // закрытие окна = свернуть в трей, иначе перестанут работать будильники
    if (!quitting) {
      e.preventDefault();
      win.hide();
      trayHint();
    }
  });
  win.once("ready-to-show", () => {
    if (!hiddenStart) win.show();
    win.webContents.send("bait:state", publicState());
  });
}

// ---------- значок в трее: напоминания работают при закрытом окне ----------
let tray = null;
let quitting = false;
let trayHintShown = false;

function showWindow(raise) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (raise) {
    // будильник должен быть виден поверх других окон
    try {
      win.setAlwaysOnTop(true, "screen-saver");
      setTimeout(() => {
        try {
          if (win && !win.isDestroyed()) win.setAlwaysOnTop(false);
        } catch {}
      }, 4000);
    } catch {}
  }
}

function trayHint() {
  if (trayHintShown || !tray) return;
  trayHintShown = true;
  try {
    tray.displayBalloon({
      title: "Байт свёрнут",
      content: "Будильники и напоминания продолжат работать. Выход — правой кнопкой по значку в трее.",
      iconType: "info",
    });
  } catch {}
}

function quitApp() {
  quitting = true;
  app.quit();
}

function createTray() {
  if (tray) return;
  let icon = null;
  try {
    icon = nativeImage.createFromPath(path.join(__dirname, "bait.ico"));
    if (icon.isEmpty()) icon = null;
  } catch {}
  if (!icon) {
    // запасной вариант — иконка самого exe
    tray = new Tray(nativeImage.createEmpty());
    app
      .getFileIcon(process.execPath, { size: "small" })
      .then((ic) => {
        if (tray && ic && !ic.isEmpty()) tray.setImage(ic);
      })
      .catch(() => {});
  } else {
    tray = new Tray(icon);
  }
  tray.setToolTip("Байт");
  const menu = Menu.buildFromTemplate([
    { label: "Открыть Байт", click: showWindow },
    { type: "separator" },
    { label: "Выход", click: quitApp },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", showWindow);
  tray.on("double-click", showWindow);
}

async function boot() {
  ensureDirs();
  engine = new Engine(config, {
    status: (s) => push({ step: s.step, text: s.text }),
    log: (l) => pushLog(l),
    crash: (c) => onCrash(c),
  });
  comps = createComponents(config, COMPONENTS, { log: (l) => pushLog(l) });
  // в рабочей папке разработчика компоненты уже на месте — ничего не качаем
  const useComponents = config.packaged || !!process.env.BAIT_COMPONENTS;

  try {
    // движок — самое важное: без него нет ответов
    const engineId = await comps.pickEngine();
    pushLog("движок: " + engineId + (engineId === "engine-cuda" ? " (нашлась видеокарта NVIDIA)" : " (видеокарты NVIDIA нет)"));
    if (useComponents && !comps.isReady(engineId)) {
      push({ step: "download", what: "движок", text: "скачиваю движок" });
      await comps.ensure([engineId], (pr) =>
        push({
          step: "download",
          what: "движок",
          text: pr.text || `скачиваю движок ${pr.pct || 0}%`,
          pct: pr.pct,
          mbps: pr.speed || 0,
          gotText: pr.total ? `${fmtMb(pr.got)} из ${fmtMb(pr.total)}` : pr.text || "",
        }),
      );
      pushLog("движок готов");
    }
    push({ step: "engine", text: "проверяю модель", pct: 0 });
    await ensureModel();
    push({ step: "engine", text: "ищу свободный порт" });
    const port = await engine.startEngine();
    push({ port });
    await engine.warmup();
    const proxyPort = await engine.startProxy();
    push({ proxyPort });
    push({ step: "ready", text: "готов", pct: 100 });
    pushLog(`[${new Date().toISOString().slice(11, 19)}] Байт готов: движок ${port}, прокси ${proxyPort}`);
    // проверка обновлений — ненавязчиво, после того как окно уже открылось
    setTimeout(() => {
      checkUpdatesOnStart().catch((e) => pushLog("проверка обновлений: " + (e.message || e)));
    }, 2500);
    // голос и офис — фоном, чат уже работает
    if (useComponents) backgroundExtras();
    else startVoiceServer();
  } catch (err) {
    push({ step: "error", text: String(err.message || err), extra: null });
    pushLog("ОШИБКА: " + String(err.message || err));
  }
}

// Докачка голоса и офиса после того, как чат уже работает.
async function backgroundExtras() {
  if (!comps) return;
  const ids = ["voice", "voice-en", "univer"].filter((id) => !comps.isReady(id));
  for (const id of ids) {
    try {
      push({ extra: { title: COMPONENTS.components[id].title, pct: 0, speed: 0 } });
      await comps.install(id, (pr) =>
        push({
          extra: {
            title: pr.title || COMPONENTS.components[id].title,
            pct: pr.pct || 0,
            speed: pr.speed || 0,
            text: pr.text || "",
          },
        }),
      );
      pushLog("докачано: " + id);
    } catch (e) {
      pushLog("не удалось скачать " + id + ": " + (e.message || e));
    }
  }
  push({ extra: null });
  startVoiceServer();
}

function startVoiceServer() {
  if (!comps || !comps.isReady("voice")) return;
  voice.startServer(config, (l) => pushLog(l));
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

// ---------- своя карта осадков (открывается внутри Байта) ----------
ipcMain.handle("bait:weather-map-data", async (_e, city) => weatherMap.load(city, { dataRoot: config.dataRoot }));
ipcMain.handle("bait:weather-map-open", async (_e, city) => {
  if (mapWin && !mapWin.isDestroyed()) {
    if (city) mapWin.webContents.send("bait:weather-map-city", city);
    mapWin.show();
    mapWin.focus();
    return { ok: true };
  }
  mapWin = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 640,
    minHeight: 440,
    backgroundColor: "#14161a",
    title: "Карта осадков — Байт",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  mapWin.setMenuBarVisibility(false);
  mapWin.on("closed", () => { mapWin = null; });
  await mapWin.loadFile(path.join(__dirname, "ui", "weather-map.html"));
  if (city) mapWin.webContents.send("bait:weather-map-city", city);
  return { ok: true };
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

  push({ step: "download", what: "модель", text: "скачиваю модель (это один раз)", pct: 0, mbps: 0 });
  let done = false;
  let lastErr = null;
  for (const url of config.modelUrls || [config.modelUrl]) {
    try {
      pushLog("скачиваю модель: " + url);
      await download(url, config.modelPath, ({ got, total, pct, speed }) => {
        push({
          step: "download",
          what: "модель",
          text: `скачиваю модель ${pct.toFixed(0)}%`,
          pct,
          mbps: speed / 1024 / 1024,
          gotText: total ? `${fmtMb(got)} из ${fmtMb(total)}` : fmtMb(got),
        });
      });
      const size = fs.statSync(config.modelPath).size;
      if (size < MIN_MODEL_BYTES) throw new Error("модель скачалась не полностью (" + fmtMb(size) + ")");
      done = true;
      break;
    } catch (e) {
      lastErr = e;
      pushLog("источник модели не подошёл: " + (e.message || e));
      try {
        fs.rmSync(config.modelPath, { force: true });
      } catch {}
    }
  }
  if (!done) throw new Error("не удалось скачать модель: " + (lastErr && (lastErr.message || lastErr)));
  const size = fs.statSync(config.modelPath).size;
  pushLog(`модель готова: ${fmtMb(size)}`);
  push({ pct: 100 });
}

// ---------- чат ----------
let history = sessions.history(sessions.current().id);
let busy = false;
let aborter = null;
// что сейчас играет в окне: radio, music или ничего. Нужно, чтобы «стоп»,
// «дальше» и «тише» управляли тем плеером, который звучит сейчас.
let mediaActive = "none";
const settings = loadSettings();

function loadSettings() {
  const base = {
    voiceOn: false,
    voiceName: config.voiceName,
    voiceRate: config.voiceRate,
    fontSize: 14,
    updateFeed: "",
    componentsFeed: "",
    updatesOn: true,
    mirrorEnabled: true,
    mirrorMinMbps: 0.5,
    theme: "night",
    btnOrder: ["radioBtn", "tts", "voiceCfg", "histBtn", "quit"],
    radioStation: "",
    radioVolume: 0.8,
    customStations: [],
    musicSource: "free",
    musicVolume: 0.8,
    musicLast: null,
    eqOn: false,
    eqPreset: "Выключен",
    eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    playlists: [],
    playlistActive: "",
    musicPanelW: 600,
    musicPanelH: 0,
    musicSkin: "aimpGreen",
    plClickPlay: true,
    plRememberLast: true,
    plNumbers: true,
    plDurations: true,
    plCounter: true,
    plSortBy: "default",
    plSortDir: "asc",
    playerEqOpen: false,
    playerListOpen: true,
    extraTracks: [],
    hiddenTracks: [],
    localOrder: [],
    musicShuffle: false,
    musicRepeat: 0,
    autostart: false,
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

function cleanVoiceText(t) {
  return String(t || "").replace(/@@WEATHER@@[\s\S]*?@@/g, " ").replace(/@@WEATHER@@[\s\S]*$/, " ").replace(/\s+/g, " ").trim();
}

function sendChat(e, ev) {
  if (!e.sender.isDestroyed()) e.sender.send("bait:chat-event", ev);
}

function fireAlarms(items) {
  if (!win || win.isDestroyed()) return;
  // если окно свёрнуто в трей — показываем его, иначе звонок никто не увидит
  showWindow(true);
  for (const a of items) {
    const text =
      a.kind === "alarm"
        ? "Будильник на " + alarms.timeText(a.time) + ". Подъём!"
        : "Напоминание: " + (a.label || "без текста") + ".";
    try {
      win.webContents.send("bait:chat-event", {
        type: "alarm",
        kind: a.kind,
        text,
        time: a.time || "",
        label: a.label || "",
      });
    } catch {}
    if (settings.voiceOn) {
      try {
        voice.stopSpeak();
        voice.speak({ ...config, ...settings }, text, (ev) => {
          if (win && !win.isDestroyed()) win.webContents.send("bait:chat-event", ev);
        });
      } catch {}
    }
  }
}

function handleAlarmCmd(cmd) {
  if (cmd.action === "need-time") {
    return { text: cmd.kind === "alarm" ? "На какое время поставить будильник?" : "На какое время напомнить?" };
  }
  if (cmd.action === "list") {
    const items = alarmStore.list();
    const a = items.filter((x) => x.kind === "alarm");
    const r = items.filter((x) => x.kind === "reminder");
    if (!items.length) return { text: "Пока ничего не стоит — ни будильников, ни напоминаний." };
    const lines = [];
    if (a.length) {
      lines.push("Будильники:");
      a.forEach((x, i) => lines.push(i + 1 + ") " + alarms.describe(x)));
    }
    if (r.length) {
      lines.push("Напоминания:");
      r.forEach((x, i) => lines.push(i + 1 + ") " + alarms.describe(x)));
    }
    return { text: lines.join("\n") };
  }
  if (cmd.action === "stop") {
    return { event: { type: "alarm-stop" }, text: "Выключаю будильник." };
  }
  if (cmd.action === "delete") {
    const removed = alarmStore.remove(cmd.kind, !!cmd.all, cmd.time, !!cmd.last);
    if (!removed.length) return { text: "Не нашёл такого, чтобы удалить." };
    if (removed.length === 1) {
      return {
        text:
          "Удалил " + (cmd.kind === "alarm" ? "будильник" : "напоминание") + ": " + alarms.describe(removed[0]) + ".",
      };
    }
    return { text: (cmd.kind === "alarm" ? "Удалил будильники" : "Удалил напоминания") + ": " + removed.length + " шт." };
  }
  if (cmd.action === "set") {
    if (cmd.kind === "alarm") {
      const item = alarmStore.add(cmd);
      if (item.at) return { text: "Будильник на " + alarms.whenText(item.at) + ". Один раз." };
      return { text: "Будильник на " + alarms.timeText(item.time) + ", " + alarms.daysText(item.days) + "." };
    }
    alarmStore.add(cmd);
    return { text: "Напоминание на " + alarms.dateText(cmd.at) + (cmd.label ? ": " + cmd.label : "") + "." };
  }
  return { text: "Не понял команду с будильником." };
}

// Байт спросил «на какое время?» — следующее сообщение считаем ответом
let alarmPending = null;

// похоже ли сообщение на ответ временем: «13:52», «13», «в 7 утра», «через 20 минут»
function looksLikeTimeAnswer(s) {
  const t = String(s || "").trim();
  if (/^\d{1,2}$/.test(t)) return true;
  if (/\d{1,2}\s*[:.]\s*\d{2}/.test(t)) return true;
  if (/(утра|вечера|дня|ночи|часов|часа|минут)/.test(t)) return true;
  if (/(через|завтра|сегодня|послезавтра)/.test(t)) return true;
  return false;
}

function answerAlarm(e, cmd, userText, keepPending) {
  busy = true;
  sendChat(e, { type: "busy", value: true });
  sendChat(e, { type: "user", text: userText });
  history.push({ role: "user", content: userText });
  sessions.noteUser(userText);
  try {
    const r = handleAlarmCmd(cmd);
    if (cmd.action === "need-time") {
      if (!keepPending) alarmPending = { kind: cmd.kind, text: userText, at: Date.now() };
    } else {
      alarmPending = null;
    }
    if (r.event) sendChat(e, r.event);
    sendChat(e, { type: "final", text: r.text });
    history.push({ role: "assistant", content: r.text });
    sessions.setHistory(history);
    sendChat(e, { type: "done" });
    if (settings.voiceOn) {
      sendChat(e, { type: "speak_end" });
      voice.stopSpeak();
      voice.speak({ ...config, ...settings }, r.text, (ev) => sendChat(e, ev));
    }
  } finally {
    busy = false;
    sendChat(e, { type: "busy", value: false });
  }
}

// ---------- вложенные файлы: Word, Excel, PDF ----------
const FILES_OUT = path.join(config.dataRoot, "files-out");

// короткий запрос к модели (без потока) — нужен только для «перепиши текст»
async function askModelText(prompt) {
  if (!state.port) return "";
  const r = await httpPostJson(
    `http://127.0.0.1:${state.port}/v1/chat/completions`,
    { model: config.modelAlias, messages: [{ role: "user", content: prompt }], temperature: 0.3, max_tokens: 1200, stream: false },
    240000
  );
  if (r.status !== 200) return "";
  try {
    const j = JSON.parse(r.body);
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "";
  } catch {
    return "";
  }
}

function shortSpeak(text) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (s.length <= 220) return s;
  return s.slice(0, 200) + "…";
}

async function answerFile(e, paths, text) {
  const shown = String(text || "").trim() || (paths.length > 1 ? "объедини эти файлы" : "что в этом файле?");
  const names = paths.map((p) => path.basename(p)).join(", ");
  busy = true;
  sendChat(e, { type: "busy", value: true });
  sendChat(e, { type: "user", text: shown, fileNames: paths.map((p) => path.basename(p)) });
  history.push({ role: "user", content: shown + " [" + names + "]" });
  sessions.noteUser(shown + " [" + names + "]");
  try {
    const r = await files.handle({
      file: paths[0],
      text: shown,
      outDir: FILES_OUT,
      ask: askModelText,
      extraFiles: paths.slice(1),
    });
    let answer = String(r.text || "").trim();
    let saved = null;
    if (r.outPath) {
      try {
        const st = fs.statSync(r.outPath);
        saved = { path: r.outPath, name: path.basename(r.outPath), size: st.size };
        answer += "\n\nГотовый файл: " + saved.name;
      } catch {}
    }
    const ev = { type: "final", text: answer };
    if (saved) ev.file = saved;
    sendChat(e, ev);
    history.push({ role: "assistant", content: answer });
    sessions.setHistory(history);
    sendChat(e, { type: "done" });
    if (settings.voiceOn) {
      sendChat(e, { type: "speak_end" });
      voice.stopSpeak();
      const say = saved ? "Готово, файл можно скачать из сообщения." : shortSpeak(answer);
      if (say) voice.speak({ ...config, ...settings }, say, (x) => sendChat(e, x));
    }
  } catch (err) {
    sendChat(e, { type: "error", text: String((err && err.message) || err) });
    sendChat(e, { type: "done" });
  } finally {
    busy = false;
    sendChat(e, { type: "busy", value: false });
  }
}

// скрепка — выбрать файл
ipcMain.handle("bait:attach-pick", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Прикрепить файл",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Документы", extensions: ["docx", "xlsx", "pdf", "txt", "csv", "tsv"] },
      { name: "Word", extensions: ["docx"] },
      { name: "Excel", extensions: ["xlsx"] },
      { name: "PDF", extensions: ["pdf"] },
      { name: "Все файлы", extensions: ["*"] },
    ],
  });
  if (!r || r.canceled) return [];
  return r.filePaths.map((p) => {
    let size = 0;
    try {
      size = fs.statSync(p).size;
    } catch {}
    return { path: p, name: path.basename(p), size, kind: files.kindOf(p) };
  });
});

// сохранить готовый файл, по умолчанию в «Загрузки»
ipcMain.handle("bait:attach-save", async (_e, p) => {
  const src = String(p || "");
  if (!src || !fs.existsSync(src)) return { ok: false, error: "файл не найден" };
  const r = await dialog.showSaveDialog(win, {
    title: "Сохранить файл",
    defaultPath: path.join(app.getPath("downloads"), path.basename(src)),
    filters: [{ name: "Все файлы", extensions: ["*"] }],
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  try {
    fs.copyFileSync(src, r.filePath);
    return { ok: true, path: r.filePath };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle("bait:attach-open", async (_e, p) => {
  const src = String(p || "");
  if (!src || !fs.existsSync(src)) return { ok: false, error: "файл не найден" };
  const err = await shell.openPath(src);
  return { ok: !err, error: err || null };
});

ipcMain.on("bait:chat", async (e, text, attach) => {
  const clean = String(text || "").trim();
  const attachList = (Array.isArray(attach) ? attach : attach ? [attach] : []).filter((p) => p && fs.existsSync(p));
  if (!clean && !attachList.length) return;

  // приложен файл — работаем с документом, модель для этого не нужна
  if (attachList.length) {
    if (busy) {
      sendChat(e, { type: "error", text: "подожди, я ещё отвечаю", side: true, userText: clean });
      return;
    }
    await answerFile(e, attachList, clean);
    return;
  }

  // погода — без модели и без ожидания движка/других ответов: отвечает всегда,
  // даже если я ещё отвечаю на предыдущее сообщение
  const wctx = { dataRoot: config.dataRoot };
  const wAsk = weather.isWeatherQuestion(clean);
  const wCityAnswer = !wAsk && weather.awaitingCity(wctx) && weather.isCityAnswer(clean);
  if (wAsk || wCityAnswer) {
    let city = "";
    if (wAsk) city = weather.cityFromText(clean) || weather.lastCity(wctx);
    else city = weather.cityFromText(clean) || clean;
    let wAnswer = city ? await weather.run({ city, query: clean }, wctx) : weather.askCity(wctx);
    if (wAnswer && /^не нашёл город/.test(wAnswer)) {
      if (wAsk) wAnswer = weather.askCity(wctx);
      else wAnswer = "";
    }
    if (wAnswer) {
      const side = busy; // ответ вне очереди, пока идёт другой ответ
      if (side) {
        sendChat(e, { type: "user", text: clean, side: true });
        sendChat(e, { type: "final", text: wAnswer, side: true });
        return;
      }
      sendChat(e, { type: "user", text: clean });
      history.push({ role: "user", content: clean });
      sessions.noteUser(clean);
      sendChat(e, { type: "final", text: wAnswer });
      history.push({ role: "assistant", content: wAnswer });
      sessions.setHistory(history);
      sendChat(e, { type: "done" });
      if (settings.voiceOn) {
        sendChat(e, { type: "speak_end" });
        voice.stopSpeak();
        voice.speak({ ...config, ...settings }, cleanVoiceText(wAnswer), (ev) => sendChat(e, ev));
      }
      return;
    }
  }

  // я ещё отвечаю на предыдущее сообщение — говорим об этом, а не молчим
  if (busy) {
    sendChat(e, { type: "error", text: "подожди, я ещё отвечаю", side: true, userText: clean });
    return;
  }

  // ждали время — «13:52» или «в 7 утра» достраиваем в исходную команду
  if (alarmPending && Date.now() - alarmPending.at < 5 * 60 * 1000 && looksLikeTimeAnswer(clean)) {
    const merged =
      (alarmPending.kind === "alarm" ? alarmPending.text + " на " : alarmPending.text + " в ") + clean;
    const again = alarms.parseCommand(merged);
    if (again && again.action === "set") {
      answerAlarm(e, again, clean);
      return;
    }
    answerAlarm(e, { action: "need-time", kind: alarmPending.kind }, clean, true);
    return;
  }
  alarmPending = null;

  // будильники и напоминания — без модели
  const alarmCmd = alarms.parseCommand(clean);
  if (alarmCmd) {
    answerAlarm(e, alarmCmd, clean);
    return;
  }

  // «стоп», «дальше», «тише» управляют тем, что звучит сейчас: музыка или радио
  const CONTROL_ACTIONS = new Set(["next", "prev", "stop", "resume", "louder", "quieter"]);
  let controlCmd = null;
  if (mediaActive === "music") controlCmd = songs.parseCommand(clean, { controls: true });
  else if (mediaActive === "radio") controlCmd = radio.parseCommand(clean);
  if (controlCmd && CONTROL_ACTIONS.has(controlCmd.action)) {
    busy = true;
    sendChat(e, { type: "busy", value: true });
    sendChat(e, { type: "user", text: clean });
    history.push({ role: "user", content: clean });
    sessions.noteUser(clean);
    try {
      const r = mediaActive === "music" ? await handleMusic(controlCmd) : handleRadio(controlCmd);
      if (r.event) sendChat(e, r.event);
      r.text = await finishMusicText(r);
      sendChat(e, { type: "final", text: r.text });
      history.push({ role: "assistant", content: r.text });
      sessions.setHistory(history);
      sendChat(e, { type: "done" });
      if (settings.voiceOn) {
        sendChat(e, { type: "speak_end" });
        voice.stopSpeak();
        voice.speak({ ...config, ...settings }, r.text, (ev) => sendChat(e, ev));
      }
    } finally {
      busy = false;
      sendChat(e, { type: "busy", value: false });
    }
    return;
  }

  // музыка модели не требует: работает даже пока движок ещё запускается
  const musicCmd = songs.parseCommand(clean);
  if (musicCmd) {
    busy = true;
    sendChat(e, { type: "busy", value: true });
    sendChat(e, { type: "user", text: clean });
    history.push({ role: "user", content: clean });
    sessions.noteUser(clean);
    try {
      const r = await handleMusic(musicCmd);
      if (r.event) sendChat(e, r.event);
      r.text = await finishMusicText(r);
      sendChat(e, { type: "final", text: r.text });
      history.push({ role: "assistant", content: r.text });
      sessions.setHistory(history);
      sendChat(e, { type: "done" });
      if (settings.voiceOn) {
        sendChat(e, { type: "speak_end" });
        voice.stopSpeak();
        voice.speak({ ...config, ...settings }, r.text, (ev) => sendChat(e, ev));
      }
    } finally {
      busy = false;
      sendChat(e, { type: "busy", value: false });
    }
    return;
  }

  // радио модели не требует: работает даже пока движок ещё запускается
  const radioCmd = radio.parseCommand(clean);
  if (radioCmd) {
    busy = true;
    sendChat(e, { type: "busy", value: true });
    sendChat(e, { type: "user", text: clean });
    history.push({ role: "user", content: clean });
    sessions.noteUser(clean);
    try {
      const r = handleRadio(radioCmd);
      if (r.event) sendChat(e, r.event);
      sendChat(e, { type: "final", text: r.text });
      history.push({ role: "assistant", content: r.text });
      sessions.setHistory(history);
      sendChat(e, { type: "done" });
      if (settings.voiceOn) {
        sendChat(e, { type: "speak_end" });
        voice.stopSpeak();
        voice.speak({ ...config, ...settings }, r.text, (ev) => sendChat(e, ev));
      }
    } finally {
      busy = false;
      sendChat(e, { type: "busy", value: false });
    }
    return;
  }

  if (state.step !== "ready") {
    sendChat(e, { type: "error", text: "движок ещё не готов, подожди немного", code: "not-ready" });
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
      ctx: { dataRoot: config.dataRoot, saveText: clean, desktopDir: desktopDir(), homeDir: os.homedir() },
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
        voice.speak({ ...config, ...settings }, cleanVoiceText(answer), (ev) => sendChat(e, ev));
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
  if (comps && !comps.isReady("voice")) return { ok: false, text: "", error: "голос ещё докачивается, подожди" };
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
  voice.speak({ ...config, ...settings }, cleanVoiceText(text), (ev) => sendChat(e, ev));
  return true;
});

ipcMain.handle("bait:voices", () => voice.voiceChoices());

ipcMain.handle("bait:settings-get", () => settingsPublic());

// своя станция (добавленная пользователем вручную) или встроенная
function ownStation(id) {
  const list = Array.isArray(settings.customStations) ? settings.customStations : [];
  return list.find((s) => s.id === id) || null;
}

// станция по id: сначала встроенные, потом свои
function getStation(id) {
  return radio.byId(id) || ownStation(id);
}

ipcMain.handle("bait:settings-set", (_e, patch) => {
  if (patch && typeof patch === "object") {
    if (typeof patch.voiceOn === "boolean") settings.voiceOn = patch.voiceOn;
    if (typeof patch.voiceName === "string") settings.voiceName = patch.voiceName;
    if (Number.isFinite(patch.voiceRate)) settings.voiceRate = Math.max(-10, Math.min(10, patch.voiceRate));
    if (Number.isFinite(patch.fontSize)) settings.fontSize = Math.max(11, Math.min(22, Math.round(patch.fontSize)));
    if (typeof patch.updateFeed === "string") settings.updateFeed = patch.updateFeed.trim().slice(0, 500);
    if (typeof patch.componentsFeed === "string") settings.componentsFeed = patch.componentsFeed.trim().slice(0, 500);
    if (typeof patch.updatesOn === "boolean") settings.updatesOn = patch.updatesOn;
    if (typeof patch.mirrorEnabled === "boolean") settings.mirrorEnabled = patch.mirrorEnabled;
    if (Number.isFinite(patch.mirrorMinMbps)) settings.mirrorMinMbps = Math.max(0.05, Math.min(5, patch.mirrorMinMbps));
    if (typeof patch.theme === "string") settings.theme = patch.theme.replace(/[^a-z]/gi, "").slice(0, 20) || "night";
    if (typeof patch.radioStation === "string") settings.radioStation = getStation(patch.radioStation) ? patch.radioStation : "";
    if (Number.isFinite(patch.radioVolume)) settings.radioVolume = Math.max(0, Math.min(1, patch.radioVolume));
    if (Array.isArray(patch.customStations)) {
      settings.customStations = patch.customStations
        .filter((s) => s && typeof s.url === "string" && /^https?:\/\/\S+$/i.test(s.url.trim()))
        .slice(0, 60)
        .map((s, i) => ({
          id: String(s.id || "my-" + i + "-" + Date.now().toString(36)).slice(0, 40),
          name: String(s.name || "Своё радио").slice(0, 60),
          genre: String(s.genre || "поп").slice(0, 30),
          url: s.url.trim().slice(0, 600),
        }));
    }
    if (patch.musicSource === "local" || patch.musicSource === "free") settings.musicSource = patch.musicSource;
    if (Number.isFinite(patch.musicVolume)) settings.musicVolume = Math.max(0, Math.min(1, patch.musicVolume));
    if (patch.musicLast && typeof patch.musicLast === "object") {
      const m = patch.musicLast;
      if (typeof m.id === "string" && m.id.trim()) {
        settings.musicLast = {
          id: m.id.slice(0, 500),
          source: m.source === "local" || m.source === "archive" || m.source === "audius" ? m.source : "free",
          title: String(m.title || "").slice(0, 200),
          artist: String(m.artist || "").slice(0, 200),
          album: String(m.album || "").slice(0, 200),
          duration: Math.max(0, Math.min(86400, Number(m.duration) || 0)),
          bitrate: Math.max(0, Math.min(2000, Number(m.bitrate) || 0)),
          url: String(m.url || "").slice(0, 2000),
          path: String(m.path || "").slice(0, 1000),
        };
      } else {
        settings.musicLast = null;
      }
    }
    if (typeof patch.eqOn === "boolean") settings.eqOn = patch.eqOn;
    if (typeof patch.eqPreset === "string") settings.eqPreset = patch.eqPreset.slice(0, 40);
    if (Array.isArray(patch.eqBands)) {
      settings.eqBands = patch.eqBands
        .slice(0, 10)
        .map((x) => Math.max(-12, Math.min(12, Number(x) || 0)));
      while (settings.eqBands.length < 10) settings.eqBands.push(0);
    }
    if (Array.isArray(patch.playlists)) {
      settings.playlists = patch.playlists
        .filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.tracks))
        .slice(0, 100)
        .map((p) => ({
          id: p.id.slice(0, 40),
          name: p.name.slice(0, 40),
          tracks: p.tracks.filter((x) => typeof x === "string").slice(0, 5000),
        }));
    }
    if (typeof patch.playlistActive === "string") settings.playlistActive = patch.playlistActive.slice(0, 40);
    if (Number.isFinite(patch.musicPanelW)) settings.musicPanelW = Math.max(300, Math.min(1600, Math.round(patch.musicPanelW)));
    if (Number.isFinite(patch.musicPanelH)) settings.musicPanelH = Math.max(0, Math.min(2000, Math.round(patch.musicPanelH)));
    if (typeof patch.musicSkin === "string" && patch.musicSkin.trim()) settings.musicSkin = patch.musicSkin.trim().slice(0, 60);
    // настройки плеера (галочки и списки в окне настроек плеера)
    if (typeof patch.plClickPlay === "boolean") settings.plClickPlay = patch.plClickPlay;
    if (typeof patch.plRememberLast === "boolean") settings.plRememberLast = patch.plRememberLast;
    if (typeof patch.plNumbers === "boolean") settings.plNumbers = patch.plNumbers;
    if (typeof patch.plDurations === "boolean") settings.plDurations = patch.plDurations;
    if (typeof patch.plCounter === "boolean") settings.plCounter = patch.plCounter;
    if (typeof patch.plSortBy === "string" && patch.plSortBy.trim()) settings.plSortBy = patch.plSortBy.trim().slice(0, 30);
    if (patch.plSortDir === "asc" || patch.plSortDir === "desc") settings.plSortDir = patch.plSortDir;
    if (typeof patch.playerEqOpen === "boolean") settings.playerEqOpen = patch.playerEqOpen;
    if (typeof patch.playerListOpen === "boolean") settings.playerListOpen = patch.playerListOpen;
    if (typeof patch.musicShuffle === "boolean") settings.musicShuffle = patch.musicShuffle;
    if (Number.isFinite(patch.musicRepeat)) settings.musicRepeat = Math.max(0, Math.min(2, Math.round(patch.musicRepeat)));
    if (Array.isArray(patch.extraTracks)) {
      settings.extraTracks = patch.extraTracks
        .filter((t) => t && typeof t.path === "string" && t.path)
        .slice(0, 5000)
        .map((t) => ({
          id: String(t.id || "").slice(0, 500),
          source: "local",
          title: String(t.title || "").slice(0, 300),
          artist: String(t.artist || "").slice(0, 300),
          album: String(t.album || "").slice(0, 300),
          duration: Math.max(0, Math.min(86400, Number(t.duration) || 0)),
          bitrate: Math.max(0, Math.min(2000, Number(t.bitrate) || 0)),
          url: String(t.url || "").slice(0, 2000),
          path: t.path.slice(0, 1000),
        }));
    }
    if (Array.isArray(patch.hiddenTracks)) {
      settings.hiddenTracks = patch.hiddenTracks
        .filter((p) => typeof p === "string")
        .slice(0, 5000)
        .map((p) => p.slice(0, 1000));
    }
    if (Array.isArray(patch.localOrder)) {
      settings.localOrder = patch.localOrder
        .filter((p) => typeof p === "string")
        .slice(0, 5000)
        .map((p) => p.slice(0, 1000));
    }
    if (typeof patch.autostart === "boolean") {
      settings.autostart = patch.autostart;
      applyAutostart();
    }
    if (Array.isArray(patch.btnOrder)) {
      settings.btnOrder = patch.btnOrder
        .filter((x) => typeof x === "string" && /^[a-zA-Z]{2,20}$/.test(x))
        .slice(0, 20);
    }
    if (Array.isArray(patch.footerOrder)) {
      settings.footerOrder = patch.footerOrder
        .filter((x) => typeof x === "string" && /^[a-zA-Z]{2,20}$/.test(x))
        .slice(0, 10);
    }
    saveSettings();
  }
  return settingsPublic();
});

// что окно знает о настройках (без служебных полей)
function settingsPublic() {
  return {
    voiceOn: settings.voiceOn,
    voiceName: settings.voiceName,
    voiceRate: settings.voiceRate,
    fontSize: settings.fontSize,
    updateFeed: settings.updateFeed,
    componentsFeed: settings.componentsFeed || "",
    updatesOn: settings.updatesOn !== false,
    mirrorEnabled: settings.mirrorEnabled !== false,
    mirrorMinMbps: Number.isFinite(settings.mirrorMinMbps) ? settings.mirrorMinMbps : 0.5,
    theme: settings.theme,
    btnOrder: settings.btnOrder || [],
    footerOrder: settings.footerOrder || [],
    radioStation: settings.radioStation || "",
    customStations: Array.isArray(settings.customStations) ? settings.customStations : [],
    radioVolume: Number.isFinite(settings.radioVolume) ? settings.radioVolume : 0.8,
    musicSource: settings.musicSource === "local" ? "local" : "free",
    musicVolume: Number.isFinite(settings.musicVolume) ? settings.musicVolume : 0.8,
    musicLast: settings.musicLast && typeof settings.musicLast === "object" ? settings.musicLast : null,
    eqOn: !!settings.eqOn,
    eqPreset: settings.eqPreset || "Выключен",
    eqBands: Array.isArray(settings.eqBands) ? settings.eqBands : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    playlists: Array.isArray(settings.playlists) ? settings.playlists : [],
    playlistActive: settings.playlistActive || "",
    musicPanelW: Number.isFinite(settings.musicPanelW) ? settings.musicPanelW : 600,
    musicPanelH: Number.isFinite(settings.musicPanelH) ? settings.musicPanelH : 0,
    musicSkin: typeof settings.musicSkin === "string" && settings.musicSkin ? settings.musicSkin : "aimpGreen",
    plClickPlay: settings.plClickPlay !== false,
    plRememberLast: settings.plRememberLast !== false,
    plNumbers: settings.plNumbers !== false,
    plDurations: settings.plDurations !== false,
    plCounter: settings.plCounter !== false,
    plSortBy: typeof settings.plSortBy === "string" && settings.plSortBy ? settings.plSortBy : "default",
    plSortDir: settings.plSortDir === "desc" ? "desc" : "asc",
    playerEqOpen: !!settings.playerEqOpen,
    playerListOpen: settings.playerListOpen !== false,
    extraTracks: Array.isArray(settings.extraTracks) ? settings.extraTracks : [],
    hiddenTracks: Array.isArray(settings.hiddenTracks) ? settings.hiddenTracks : [],
    localOrder: Array.isArray(settings.localOrder) ? settings.localOrder : [],
    musicShuffle: !!settings.musicShuffle,
    musicRepeat: Number.isFinite(settings.musicRepeat) ? Math.max(0, Math.min(2, Math.round(settings.musicRepeat))) : 0,
    autostart: autostartEnabled(),
  };
}

// ---------- автозапуск при включении компьютера ----------
// Пишем запись в автозагрузку Windows через Electron; стартуем свёрнутым в трей.
function autostartEnabled() {
  try {
    if (!config.packaged) return !!settings.autostart;
    // Electron по-разному сопоставляет запись (с name, с args, без них) — проверяем все варианты
    const variants = [
      { name: "Bait", path: process.execPath, args: ["--hidden"] },
      { name: "Bait" },
      { path: process.execPath, args: ["--hidden"] },
      {},
    ];
    for (const v of variants) {
      try {
        if (app.getLoginItemSettings(v).openAtLogin) return true;
      } catch {}
    }
    return !!settings.autostart;
  } catch {
    return !!settings.autostart;
  }
}

function applyAutostart() {
  try {
    if (!config.packaged) return; // в режиме разработки запись в автозагрузку не нужна
    const on = !!settings.autostart;
    app.setLoginItemSettings({
      openAtLogin: on,
      path: process.execPath,
      args: ["--hidden"],
      name: "Bait",
    });
  } catch (e) {
    pushLog("автозапуск не настроился: " + (e.message || e));
  }
}

// список станций и стилей для окна
ipcMain.handle("bait:radio-stations", () => ({ stations: radio.list(), genres: radio.GENRES }));

// проверка адреса своего радио: поток должен ответить и быть потоком, а не страницей
async function radioCheckStream(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return { ok: false, reason: "нужен адрес вида https://…" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: ctrl.signal,
      headers: { "User-Agent": "Bait/radio", "Icy-MetaData": "0", Accept: "*/*" },
    });
    const type = String(res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok) return { ok: false, reason: "поток ответил " + res.status };
    const isStream = /audio|mpegurl|m3u|ogg|aac|flac|mp3|octet-stream|video\/mp2t/i.test(type);
    if (isStream) {
      try {
        if (res.body && res.body.cancel) await res.body.cancel();
      } catch (e) {}
      return { ok: true, status: res.status, type };
    }
    // иногда поток отдаётся как text/plain — смотрим первые строки на плейлист
    const head = await res.text().catch(() => "");
    if (/#EXTM3U|#EXT-X-|^http/i.test(head.slice(0, 2000))) {
      return { ok: true, status: res.status, type: type || "playlist" };
    }
    if (/text\/html/i.test(type)) return { ok: false, reason: "по адресу страница, а не поток" };
    return { ok: false, reason: "по адресу не поток (" + (type || "без типа") + ")" };
  } catch (e) {
    const msg = e && e.name === "AbortError" ? "поток не ответил за 6 секунд" : String((e && e.message) || e);
    return { ok: false, reason: msg };
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle("bait:radio-check", (_e, url) => radioCheckStream(url));

// ---------- запись эфира на рабочий стол ----------
// Пишем поток станции во временный файл, при остановке отдаём mp3:
// mp3-поток переносим как есть, aac — перекодируем ffmpeg (если он есть рядом с Батом).
let radioRec = null;

function desktopDir() {
  try {
    return app.getPath("desktop");
  } catch {
    return path.join(os.homedir(), "Desktop");
  }
}

function recTmpDir() {
  const d = path.join(path.dirname(app.getPath("exe")), "cache", "rec");
  try {
    fs.mkdirSync(d, { recursive: true });
  } catch {}
  return d;
}

function findFfmpeg() {
  const list = [
    process.env.BAIT_FFMPEG,
    path.join(path.dirname(app.getPath("exe")), "ffmpeg", "ffmpeg.exe"),
    process.resourcesPath ? path.join(process.resourcesPath, "ffmpeg", "ffmpeg.exe") : "",
    "C:\\BaitDev\\ffmpeg\\ffmpeg.exe",
  ].filter(Boolean);
  for (const p of list) {
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch {}
  }
  return "";
}

function recDay(d) {
  return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear();
}

function recHHMM(d) {
  return String(d.getHours()).padStart(2, "0") + "." + String(d.getMinutes()).padStart(2, "0");
}

// «Наше радио - 10.12.2026 13.17-14.17.mp3»: имя станции, дата и отрезок времени
function safeFilePart(s) {
  return String(s || "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function nextRecName(dir, stationName, startedAt, endedAt) {
  const who = safeFilePart(stationName) || "радио";
  const base = who + " - " + recDay(new Date(startedAt)) + " " + recHHMM(new Date(startedAt)) + "-" + recHHMM(new Date(endedAt));
  for (let i = 0; i < 10000; i++) {
    const name = base + (i ? " (" + (i + 1) + ")" : "") + ".mp3";
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) return { name, path: p };
  }
  const name = who + "-" + Date.now() + ".mp3";
  return { name, path: path.join(dir, name) };
}

function runFfmpegToMp3(ffmpeg, src, dst) {
  return new Promise((resolve) => {
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vn", "-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", dst];
    let err = "";
    let p = null;
    try {
      p = spawn(ffmpeg, args, { windowsHide: true });
    } catch (e) {
      return resolve({ ok: false, error: e.message });
    }
    p.stderr.on("data", (d) => {
      if (err.length < 800) err += String(d);
    });
    p.on("error", (e) => resolve({ ok: false, error: e.message }));
    p.on("exit", (code) => {
      let size = 0;
      try {
        size = fs.statSync(dst).size;
      } catch {}
      resolve({ ok: code === 0 && size > 0, error: err.trim(), code, size });
    });
  });
}

function moveFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
    fs.unlinkSync(from);
  }
}

function radioRecStart(url, stationName) {
  return new Promise((resolve) => {
    if (radioRec) return resolve({ ok: false, error: "запись уже идёт" });
    let u = null;
    try {
      u = new URL(String(url || ""));
    } catch {
      return resolve({ ok: false, error: "плохая ссылка станции" });
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return resolve({ ok: false, error: "плохая ссылка станции" });
    const mod = u.protocol === "https:" ? https : http;
    const ext = /aac/i.test(u.href) ? ".aac" : ".mp3";
    const startedAt = Date.now();
    const target = { path: path.join(recTmpDir(), "rec-" + startedAt + ext), name: "" };
    const file = fs.createWriteStream(target.path);
    const session = { info: { path: target.path, ext, startedAt, station: String(stationName || "") }, stop: null };
    let closed = false;

    const closeAll = () =>
      new Promise((done) => {
        const t = setTimeout(done, 1500);
        file.on("close", () => {
          clearTimeout(t);
          done();
        });
        try {
          file.end();
        } catch {}
      });

    const shutdownSession = async () => {
      if (closed) return;
      closed = true;
      try {
        session.req && session.req.destroy();
      } catch {}
      await closeAll();
      if (radioRec === session) radioRec = null;
    };

    session.stop = shutdownSession;

    const fail = async (text) => {
      if (closed) return;
      await shutdownSession();
      try {
        if (!fs.existsSync(target.path) || fs.statSync(target.path).size === 0) fs.unlinkSync(target.path);
      } catch {}
      resolve({ ok: false, error: text });
    };

    const req = mod.get(
      u,
      { headers: { "User-Agent": "Bait/1.0", Accept: "*/*", "Icy-MetaData": "0" } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          shutdownSession().then(() => {
            try {
              fs.unlinkSync(target.path);
            } catch {}
            // адрес перенаправления: пробуем ещё раз
            resolve(radioRecStart(new URL(res.headers.location, u).href));
          });
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          fail("станция ответила кодом " + res.statusCode);
          return;
        }
        res.pipe(file);
        res.on("error", () => fail("обрыв связи"));
        file.on("error", () => fail("не удалось записать файл"));
        radioRec = session;
        resolve({ ok: true, startedAt });
      },
    );

    session.req = req;
    req.on("error", (e) => fail(e && e.message ? e.message : "нет связи"));
    req.setTimeout(20000, () => {
      if (!radioRec) req.destroy();
    });
  });
}

ipcMain.handle("bait:radio-rec-start", (_e, url, name) => radioRecStart(url, name));

ipcMain.handle("bait:radio-rec-stop", async () => {
  if (!radioRec) return { ok: false };
  const info = { ...radioRec.info };
  await radioRec.stop();
  let size = 0;
  try {
    size = fs.statSync(info.path).size;
  } catch {}
  if (!size) {
    try {
      fs.unlinkSync(info.path);
    } catch {}
    return { ok: false, error: "пустая запись" };
  }
  const endedAt = Date.now();
  const dir = desktopDir();
  const fin = nextRecName(dir, info.station, info.startedAt, endedAt);
  let outName = "";
  let note = "";
  if (info.ext === ".mp3") {
    moveFile(info.path, fin.path);
    outName = fin.name;
  } else {
    const ffmpeg = findFfmpeg();
    if (ffmpeg) {
      const r = await runFfmpegToMp3(ffmpeg, info.path, fin.path);
      if (r.ok) {
        try {
          fs.unlinkSync(info.path);
        } catch {}
        outName = fin.name;
      } else {
        try {
          fs.unlinkSync(fin.path);
        } catch {}
        note = "не удалось перекодировать в mp3";
      }
    } else {
      note = "не найден ffmpeg";
    }
    if (!outName) {
      // запасной путь: отдаём исходный формат, но с тем же именем и датой
      const alt = fin.name.replace(/\.mp3$/, ".aac");
      const altPath = path.join(dir, alt);
      moveFile(info.path, altPath);
      outName = alt;
    }
  }
  return { ok: true, name: outName, startedAt: info.startedAt, endedAt, size, note };
});

// ---------- музыка: свободные треки и своя папка ----------
function safeMusicName(t) {
  const artist = String(t.artist || "").trim();
  let title = String(t.title || "").trim();
  // в названии уже есть исполнитель — не дублируем «КИНО - КИНО - …»
  if (artist && title.toLowerCase().startsWith(artist.toLowerCase())) {
    title = title.slice(artist.length).replace(/^[\s\-–—:.]+/, "").trim();
  }
  const base = safeFilePart((artist && title ? artist + " - " : "") + title) || "трек";
  let ext = ".mp3";
  try {
    const u = new URL(t.url);
    const m = path.extname(u.pathname).toLowerCase();
    if (/^\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/.test(m)) ext = m;
  } catch {}
  for (let i = 0; i < 5000; i++) {
    const name = base + (i ? " (" + (i + 1) + ")" : "") + ext;
    if (!fs.existsSync(path.join(desktopDir(), name))) return name;
  }
  return base + " - " + Date.now() + ext;
}

function downloadFile(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error("слишком много перенаправлений"));
    let u;
    try {
      u = new URL(String(url));
    } catch {
      return reject(new Error("плохая ссылка"));
    }
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.get(u, { headers: { "User-Agent": "Bait/0.1" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return downloadFile(new URL(res.headers.location, u).toString(), dest, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error("HTTP " + res.statusCode));
      }
      const ws = fs.createWriteStream(dest);
      res.pipe(ws);
      ws.on("finish", () => ws.close(() => resolve(dest)));
      ws.on("error", reject);
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(60000, () => req.destroy(new Error("таймаут загрузки")));
  });
}

// «REC» у музыки: сохранить трек на рабочий стол.
// Своя папка — просто копия файла. Открытый архив — скачивание.
// Audius не сохраняем: их правила это запрещают.
async function musicSave(track) {
  const t = track && typeof track === "object" ? track : null;
  if (!t || !t.url) return { ok: false, error: "нечего сохранять" };
  if (t.source === "audius") return { ok: false, error: "правила Audius запрещают запись" };
  const dir = desktopDir();
  const name = safeMusicName(t);
  const dest = path.join(dir, name);
  try {
    if (t.source === "local" && t.path) {
      if (!fs.existsSync(t.path)) throw new Error("файл не найден");
      fs.copyFileSync(t.path, dest);
    } else {
      await downloadFile(t.url, dest);
    }
    const size = fs.statSync(dest).size;
    if (!size) throw new Error("пустой файл");
    return { ok: true, name };
  } catch (e) {
    try {
      fs.unlinkSync(dest);
    } catch {}
    return { ok: false, error: String(e.message || e) };
  }
}

ipcMain.handle("bait:music-state", () => ({
  source: settings.musicSource === "local" ? "local" : "free",
  volume: Number.isFinite(settings.musicVolume) ? settings.musicVolume : 0.8,
  dir: music.dirGet(),
}));

// окно сообщает, что звучит: радио или музыка (для команд «стоп/дальше/тише»)
ipcMain.handle("bait:media-active", (_e, kind) => {
  mediaActive = kind === "music" || kind === "radio" ? kind : "none";
  return mediaActive;
});

// окно сообщает название трека после «следующая / предыдущая песня»
let musicNowResolver = null;
function waitMusicNow(ms) {
  return new Promise((resolve) => {
    musicNowResolver = resolve;
    setTimeout(() => {
      if (musicNowResolver === resolve) {
        musicNowResolver = null;
        resolve(null);
      }
    }, ms);
  });
}
ipcMain.handle("bait:music-now", (_e, info) => {
  const r = musicNowResolver;
  musicNowResolver = null;
  if (r) r(info || null);
  return true;
});

// «следующая/предыдущая песня»: окно переключает трек и присылает его название
async function finishMusicText(r) {
  if (!r || !r.awaitTrack) return r ? r.text : "";
  const t = await waitMusicNow(2000);
  if (t && t.title) {
    const head = r.awaitTrack === "next" ? "Следующая песня: «" : "Предыдущая песня: «";
    return head + t.title + "»" + (t.artist ? " — " + t.artist : "") + ".";
  }
  return r.awaitTrack === "next" ? "Следующая песня." : "Предыдущая песня.";
}

ipcMain.handle("bait:music-dir-pick", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Папка с музыкой",
    properties: ["openDirectory"],
  });
  if (!r || r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, ...music.dirGet() };
  const d = music.dirSet(r.filePaths[0]);
  const s = music.scan();
  return { ok: true, ...d, count: s.count || 0, error: s.ok ? "" : s.error };
});

ipcMain.handle("bait:music-scan", () => music.scan());

ipcMain.handle("bait:music-search", async (_e, source, query) => {
  try {
    // своя папка — отдаём весь список (плеер-список), поиск по сети — короткий
    const r = await music.search(source, query, source === "local" ? 1000 : 20);
    return { ok: true, source: r.source, tracks: r.tracks || [], fallback: r.fallback || "" };
  } catch (e) {
    return { ok: false, error: String(e.message || e), tracks: [] };
  }
});

ipcMain.handle("bait:music-save", (_e, track) => musicSave(track));

ipcMain.handle("bait:music-add-paths", async (_e, paths) => { try { const songs = require("./songs.js"); return songs.scanPaths ? await songs.scanPaths(paths || []) : { ok: true, tracks: [] }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle("bait:music-add-files", async (_e) => { if (!win) return { ok:false, error:"нет окна" }; const r = await dialog.showOpenDialog(win, { title:"Добавить файлы", properties:["openFile","multiSelections"], filters:[{ name:"Аудио", extensions:["mp3","flac","wav","ogg","m4a","aac","wma","opus"] }] }); if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok:false, error:"отменено" }; return { ok:true, paths:r.filePaths }; });
ipcMain.handle("bait:music-add-folder", async (_e) => { if (!win) return { ok:false, error:"нет окна" }; const r = await dialog.showOpenDialog(win, { title:"Добавить папку", properties:["openDirectory"] }); if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok:false, error:"отменено" }; return { ok:true, paths:r.filePaths }; });
ipcMain.handle("bait:music-m3u-export", async (_e, name, lines) => { try { const p = await dialog.showSaveDialog(win, { title:"Экспорт плейлиста (.m3u)", defaultPath:String(name||"playlist.m3u"), filters:[{ name:"M3U", extensions:["m3u","m3u8"] }] }); if (!p || p.canceled) return { ok:false, error:"отменено" }; fs.writeFileSync(p.filePath, String(lines||"").replace(/\r\n/g,"\n"), "utf8"); return { ok:true }; } catch (e) { return { ok:false, error:String(e.message||e) }; } });
ipcMain.handle("bait:music-m3u-import", async (_e) => { try { const r = await dialog.showOpenDialog(win, { title:"Импорт плейлиста (.m3u)", properties:["openFile"], filters:[{ name:"M3U", extensions:["m3u","m3u8"] }] }); if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok:false, error:"отменено" }; const p0 = r.filePaths[0], t = fs.readFileSync(p0, "utf8"); const s = require("./songs.js"); const lines = (s.parseM3u && s.parseM3u(t)) || []; const dir = String(p0).replace(/[^\/]+$/, ""); const paths = []; for (const l of lines) { let c = String(l||""); if (!c) continue; let abs = c; if (!/^(?:[a-z]:|\\|file:\/\/)/i.test(c)) abs = require("path").join(dir, c); else if (/^file:\/\/\/?/i.test(c)) abs = decodeURI(c).replace(/^file:\/\/\/?/, "/"); if (/\.(mp3|flac|wav|ogg|m4a|aac|wma|opus)$/i.test(abs)) paths.push(abs); } return { ok:true, paths:paths }; } catch (e) { return { ok:false, error:String(e.message||e) }; } });

ipcMain.handle("bait:music-skin-pick", async (_e) => {
  if (!win) return { ok: false, error: "нет окна" };
  let r;
  try {
    r = await dialog.showOpenDialog(win, { title: "Загрузить скин (.css)", properties: ["openFile"], filters: [{ name: "CSS", extensions: ["css"] }] });
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
  if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, error: "отменено" };
  const p = r.filePaths[0];
  let css;
  try { css = fs.readFileSync(p, "utf8"); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  if (!css || !/--pl-/.test(css)) return { ok: false, error: "в файле нет переменных --pl-*" };
  return { ok: true, name: String(p.split(/[\\/]/).pop() || "skin.css"), css };
});


// подсказки, если название перепутано: ищем по частям запроса и берём похожие
async function musicSuggestions(src, query) {
  const words = String(query).split(/\s+/).filter((w) => w.length > 2);
  const variants = [];
  if (words.length > 1) variants.push(words.slice(0, 2).join(" "));
  if (words.length > 1) variants.push(words[words.length - 1]);
  if (words.length) variants.push(words[0]);
  const seen = new Set();
  const pool = [];
  for (const q of variants.slice(0, 3)) {
    try {
      const r = await music.search(src, q, 15);
      for (const t of (r && r.tracks) || []) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        pool.push(t);
      }
    } catch {}
    if (pool.length >= 12) break;
  }
  return music.best(pool, query, 5);
}

async function handleMusic(cmd) {
  if (cmd.action === "focus") {
    return {
      event: { type: "music", action: "focus" },
      text: "Открываю музыку: выбери «Свободная музыка» или свою папку.",
    };
  }
  if (cmd.action === "louder" || cmd.action === "quieter") {
    const v = Number.isFinite(settings.musicVolume) ? settings.musicVolume : 0.8;
    settings.musicVolume = Math.round(Math.max(0, Math.min(1, v + (cmd.action === "louder" ? 0.1 : -0.1))) * 100) / 100;
    saveSettings();
    const pct = Math.round(settings.musicVolume * 100);
    return {
      event: { type: "music", action: "volume", volume: settings.musicVolume },
      text: (cmd.action === "louder" ? "Сделал громче" : "Сделал тише") + " — " + pct + " %.",
    };
  }
  if (cmd.action === "next" || cmd.action === "prev") {
    return {
      event: { type: "music", action: cmd.action },
      awaitTrack: cmd.action,
      text: cmd.action === "next" ? "Следующая песня." : "Предыдущая песня.",
    };
  }
  if (["stop", "resume"].includes(cmd.action)) {
    const words = {
      stop: "Останавливаю музыку.",
      resume: "Продолжаю музыку.",
    };
    return { event: { type: "music", action: cmd.action }, text: words[cmd.action] };
  }
  const src = settings.musicSource === "local" ? "local" : "free";
  let res = null;
  try {
    res = await music.search(src, cmd.query, 8);
  } catch (e) {
    return {
      event: { type: "music", action: "none" },
      text: "Музыка сейчас недоступна: " + String(e.message || e) + ".",
    };
  }
  const tracks = (res && res.tracks) || [];
  if (tracks.length) {
    const t = tracks[0];
    return {
      event: {
        type: "music",
        action: "play",
        track: t,
        list: tracks.slice(0, 5),
        volume: Number.isFinite(settings.musicVolume) ? settings.musicVolume : 0.8,
        source: src,
      },
      text: "Включаю «" + t.title + "»" + (t.artist ? " — " + t.artist : "") + ".",
    };
  }
  const alts = await musicSuggestions(src, cmd.query);
  if (alts.length) {
    return {
      event: { type: "music", action: "suggest", list: alts, query: cmd.query },
      text:
        "Песню «" + cmd.query + "» не нашёл. Может, ты имел в виду: " +
        alts.map((t, i) => i + 1 + ") «" + t.title + "»" + (t.artist ? " — " + t.artist : "")).join("; ") +
        "? Скажи номер или точное название.",
    };
  }
  return {
    event: { type: "music", action: "none" },
    text: "Песню «" + cmd.query + "» не нашёл и похожих тоже. Попробуй назвать исполнителя или другое название.",
  };
}

// команда радио из чата: обновляет настройки, возвращает событие окну и текст ответа
function handleRadio(cmd) {
  const vol = Number.isFinite(settings.radioVolume) ? settings.radioVolume : 0.8;

  if (cmd.action === "stop") {
    return { event: { type: "radio", action: "stop" }, text: "Выключаю радио." };
  }

  if (cmd.action === "resume") {
    return { event: { type: "radio", action: "resume" }, text: "Продолжаю радио." };
  }

  if (cmd.action === "louder" || cmd.action === "quieter") {
    const v = Math.max(0, Math.min(1, vol + (cmd.action === "louder" ? 0.1 : -0.1)));
    settings.radioVolume = Math.round(v * 100) / 100;
    saveSettings();
    const pct = Math.round(settings.radioVolume * 100);
    const text =
      pct >= 100 ? "Громче уже некуда - 100 %" : pct <= 0 ? "Совсем тихо - 0 %" : cmd.action === "louder" ? "Сделал громче - " + pct + " %" : "Сделал тише - " + pct + " %";
    return { event: { type: "radio", action: "volume", volume: settings.radioVolume }, text };
  }

  if (cmd.action === "unknown") {
    return { event: { type: "radio", action: "none" }, text: "Не нашёл станцию «" + cmd.name + "». Скажи название иначе, например «Европа Плюс» или «Рекорд»." };
  }

  if (cmd.action === "next" || cmd.action === "prev") {
    const st = radio.neighbour(settings.radioStation, cmd.action === "next" ? 1 : -1);
    settings.radioStation = st.id;
    saveSettings();
    return {
      event: { type: "radio", action: "play", station: st, volume: vol },
      text: (cmd.action === "next" ? "Следующая станция" : "Предыдущая станция") + " — «" + st.name + "».",
    };
  }

  // play
  let st = cmd.stationId ? radio.byId(cmd.stationId) : null;
  if (!st && cmd.genre) {
    if (cmd.step && typeof radio.nextInGenre === "function") st = radio.byId(radio.nextInGenre(cmd.genre, cmd.step, (settings.radioStation || "")));
    if (!st) st = radio.byGenre(cmd.genre);
  }
  if (!st) st = getStation(settings.radioStation) || radio.list()[0];
  settings.radioStation = st.id;
  saveSettings();
  return { event: { type: "radio", action: "play", station: st, volume: vol }, text: "Включаю радио «" + st.name + "»." };
}

ipcMain.handle("bait:new-chat", () => {
  history = [];
  const id = sessions.startNew();
  return { ok: true, id };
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
    const available = isNewer(j.version, APP_VERSION);
    const url = String(j.url || "");
    return {
      current: APP_VERSION,
      latest: String(j.version),
      available,
      url,
      size: available && url ? await updates.remoteSize(url) : 0,
      notes: String(j.notes || ""),
      sha256: String(j.sha256 || ""),
    };
  } catch (e) {
    return { current: APP_VERSION, available: false, error: String(e.message || e) };
  }
}

ipcMain.handle("bait:update-check", () => checkUpdates());
ipcMain.handle("bait:update-version", () => APP_VERSION);

// ---------- обновления при запуске: сам Байт и компоненты ----------
let lastUpdates = null;
let lastComponentsManifest = null;
let updatesDismissed = false;

function sendUpdateProgress(pr) {
  if (win && !win.isDestroyed()) win.webContents.send("bait:update-progress", pr);
}

async function checkAllUpdates() {
  const out = {
    app: { current: APP_VERSION, available: false },
    components: [],
    errors: [],
    checkedAt: new Date().toISOString(),
  };
  try {
    const feed = settings.updateFeed || updates.DEFAULT_APP_FEED;
    out.app = await updates.checkApp(APP_VERSION, feed);
  } catch (e) {
    out.errors.push("Байт: " + String(e.message || e));
  }
  try {
    if (comps) {
      const feed = settings.componentsFeed || updates.DEFAULT_COMPONENTS_FEED;
      const remote = await updates.readJson(feed);
      if (!remote || !remote.parts || !remote.components) throw new Error("манифест компонентов пуст");
      lastComponentsManifest = remote;
      out.components = comps.updates(remote);
    }
  } catch (e) {
    out.errors.push("компоненты: " + String(e.message || e));
  }
  lastUpdates = out;
  return out;
}

async function applyAppUpdate(appInfo) {
  if (!appInfo || !appInfo.url) throw new Error("нет ссылки на новый установщик");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bait-upd-"));
  const dest = path.join(dir, "Bait-Setup.exe");
  await updates.download(appInfo.url, dest, (pr) =>
    sendUpdateProgress({ kind: "app", title: "Байт " + (appInfo.latest || ""), pct: pr.pct, speed: pr.speed }),
    {
      mirrorUrl: settings.mirrorEnabled === false ? "" : (appInfo.mirrorUrl || ""),
      minMbps: settings.mirrorMinMbps,
      onSwitch: (mbps) =>
        sendUpdateProgress({
          kind: "app",
          title: "Байт " + (appInfo.latest || ""),
          pct: 0,
          speed: 0,
          text: "низкая скорость (" + mbps.toFixed(1).replace(".", ",") + " МБ/с) — переключаюсь на зеркало",
        }),
    },
  );
  if (appInfo.sha256) {
    const sum = await updates.sha256(dest);
    if (sum.toLowerCase() !== appInfo.sha256.toLowerCase()) {
      throw new Error("скачанный установщик повреждён (не сошлась контрольная сумма)");
    }
  }
  pushLog("скачан новый установщик Байта, запускаю установку");
  // установщик сам закроет Байт и после установки запустит новую версию
  const p = spawn(dest, ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  p.unref();
  setTimeout(() => app.quit(), 800);
  return true;
}

async function applyComponentUpdates(ids) {
  if (!comps) throw new Error("компоненты ещё не готовы");
  const list = ids && ids.length ? ids : (lastUpdates ? lastUpdates.components.map((c) => c.id) : []);
  if (!list.length) return { done: [], failed: [] };
  // освобождаем файлы: движок и голос должны быть остановлены
  try {
    if (engine) await engine.stop();
  } catch {}
  try {
    voice.stop();
  } catch {}
  const done = [];
  const failed = [];
  // Один сбой (например, не скачался один архив) не должен останавливать всё:
  // раньше список обрывался на первой ошибке, и приходилось жать «Обновить» снова.
  for (const id of list) {
    const title = COMPONENTS.components[id] ? COMPONENTS.components[id].title : id;
    let lastErr = null;
    let ok = false;
    for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
      sendUpdateProgress({
        kind: "component",
        id,
        title,
        pct: 0,
        speed: 0,
        total: 0,
        got: 0,
        text: attempt > 1 ? "повторяю…" : "обновляю",
      });
      try {
        await comps.install(
          id,
          (pr) =>
            sendUpdateProgress({
              kind: "component",
              id,
              title: pr.title || id,
              pct: pr.pct || 0,
              speed: pr.speed || 0,
              got: pr.got || 0,
              total: pr.total || 0,
              text: pr.text || "",
            }),
          {
            force: true,
            manifest: lastComponentsManifest,
            mirrorEnabled: settings.mirrorEnabled !== false,
            mirrorMinMbps: settings.mirrorMinMbps || 0.5,
          },
        );
        ok = true;
      } catch (e) {
        lastErr = e;
        pushLog("не удалось обновить " + id + " (попытка " + attempt + "): " + (e.message || e));
        if (attempt < 2) await new Promise((r) => setTimeout(r, 1500));
      }
    }
    if (ok) {
      pushLog("обновлено: " + id);
      done.push(id);
    } else {
      failed.push({ id, title, error: String((lastErr && lastErr.message) || lastErr || "ошибка") });
    }
  }
  return { done, failed };
}

ipcMain.handle("bait:updates-check", () => checkAllUpdates());

ipcMain.handle("bait:updates-apply", async (_e, req) => {
  const r = req || {};
  const result = { ok: true, components: [], failed: [], app: false };
  try {
    if (Array.isArray(r.components) && r.components.length) {
      const upd = await applyComponentUpdates(r.components);
      result.components = upd.done;
      result.failed = upd.failed;
    }
    if (r.app && lastUpdates && lastUpdates.app && lastUpdates.app.available) {
      await applyAppUpdate(lastUpdates.app);
      result.app = true;
      return result;
    }
    if (result.failed.length) {
      // что-то не обновилось — показываем причину, но остальное уже обновлено.
      // Автоперезапуск здесь не делаем, чтобы сообщение успело показаться.
      result.ok = false;
      result.error = result.failed.map((f) => (f.title || f.id) + ": " + f.error).join("; ");
      if (result.components.length) pushLog("частично обновлено: " + result.components.join(", "));
      return result;
    }
    if (result.components.length) {
      pushLog("компоненты обновлены, перезапускаю Байт");
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 700);
    }
    return result;
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle("bait:updates-dismiss", () => {
  updatesDismissed = true;
  return true;
});

async function checkUpdatesOnStart() {
  if (settings.updatesOn === false || updatesDismissed) return;
  const r = await checkAllUpdates();
  const has = (r.app && r.app.available) || (r.components && r.components.length);
  if (has && win && !win.isDestroyed()) win.webContents.send("bait:updates-available", r);
}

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
  const text = sessions.toText(sid);
  const safe = (sessions.list().find((s) => s.id === sid)?.title || "беседа")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .trim()
    .slice(0, 60) || "беседа";
  const res = await dialog.showSaveDialog(win, {
    title: "Сохранить беседу",
    defaultPath: path.join(app.getPath("documents"), safe + ".txt"),
    filters: [
      { name: "Текст", extensions: ["txt"] },
      { name: "Markdown", extensions: ["md"] },
    ],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(res.filePath, text, "utf8");
    return { ok: true, path: res.filePath };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

ipcMain.handle("bait:clipboard-write", (_e, text) => {
  clipboard.writeText(String(text || ""));
  return true;
});

ipcMain.handle("bait:clipboard-read", () => clipboard.readText());

ipcMain.handle("bait:hide-window", () => {
  if (!win || win.isDestroyed()) return false;
  win.hide();
  trayHint();
  return true;
});

ipcMain.handle("bait:restart", async () => {
  restartCount = 0;
  if (engine) await engine.stop();
  await boot();
});
ipcMain.handle("bait:quit", async () => {
  quitting = true;
  await shutdown();
  app.quit();
});

async function shutdown() {
  try {
    globalShortcut.unregisterAll();
  } catch {}
  try {
    if (radioRec) await radioRec.stop();
  } catch {}
  try {
    voice.stop();
  } catch {}
  try {
    if (engine) await engine.stop();
  } catch {}
}

// горячая клавиша «Голос»: работает даже когда окно свёрнуто в трей
// Ctrl+Shift+Space свободна в Windows, macOS и Linux (не системная)
const VOICE_HOTKEY = "CommandOrControl+Shift+Space";

function hotkeyVoice() {
  try {
    showWindow(false);
    if (win && !win.isDestroyed()) win.webContents.send("bait:chat-event", { type: "voice-hotkey" });
  } catch {}
}

// один экземпляр: повторный запуск просто показывает окно из трея
const singleLock = app.requestSingleInstanceLock();
app.on("second-instance", () => showWindow(true));

if (!singleLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    createTray();
    applyAutostart();
    boot();
    try {
      const ok = globalShortcut.register(VOICE_HOTKEY, hotkeyVoice);
      if (!ok) pushLog("горячая клавиша " + VOICE_HOTKEY + " занята другой программой");
      else pushLog("горячая клавиша голоса: " + VOICE_HOTKEY);
    } catch (e) {
      pushLog("горячая клавиша не зарегистрировалась: " + (e.message || e));
    }
    // будильники и напоминания проверяем каждые 15 секунд
    setInterval(() => {
      try {
        const fired = alarmStore.tick(new Date());
        if (fired.length) fireAlarms(fired);
      } catch {}
    }, 15000);
  });
}

app.on("window-all-closed", async () => {
  // значок в трее живёт отдельно от окон — не выходим, иначе пропадут будильники
  if (tray) return;
  await shutdown();
  app.quit();
});

app.on("before-quit", async (e) => {
  quitting = true;
  if (!app.__baitStopped) {
    e.preventDefault();
    app.__baitStopped = true;
    await shutdown();
    app.quit();
  }
});
