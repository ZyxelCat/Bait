// components.js — докачка и распаковка частей Байта (движок, голос, офис).
//
// Каждый компонент состоит из частей (zip-архивы). Часть описывает: имя файла,
// размер, sha256, куда распаковать и список URL: сначала официальный источник,
// затем наша резервная копия на GitHub Releases.
//
// Архивы кэшируются в %LOCALAPPDATA%\Bait\cache, поэтому переустановка
// не качает их заново. Распаковка — tar.exe из System32 (bsdtar умеет zip).
const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");

const SYSTEM_ROOT = process.env.SystemRoot || "C:\\Windows";
const SYS32 = path.join(SYSTEM_ROOT, "System32");
const TAR = fs.existsSync(path.join(SYS32, "tar.exe")) ? path.join(SYS32, "tar.exe") : "tar.exe";
const NVIDIA_SMI = fs.existsSync(path.join(SYS32, "nvidia-smi.exe"))
  ? path.join(SYS32, "nvidia-smi.exe")
  : "nvidia-smi";

function cacheDir() {
  return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Bait", "cache");
}

function fileSize(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return -1;
  }
}

function rm(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {}
}

// ---------- определение видеокарты ----------
function hasNvidia() {
  return new Promise((resolve) => {
    try {
      const p = execFile(NVIDIA_SMI, ["-L"], { windowsHide: true, timeout: 10000 }, (err, stdout) => {
        resolve(!err && /GPU \d+:/i.test(String(stdout || "")));
      });
      p.on("error", () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

// ---------- скачивание с докачкой ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Размер файла по ссылке (HEAD). Нужен, чтобы не скачивать резервную ссылку,
// которая отдаёт ДРУГУЮ версию файла: раньше такой резерв качался целиком
// и всё равно не проходил проверку контрольной суммы.
function headSize(url, redirects = 0) {
  return new Promise((resolve) => {
    if (redirects > 5) return resolve(0);
    let u;
    try {
      u = new URL(url);
    } catch {
      return resolve(0);
    }
    if (u.protocol !== "https:") return resolve(0);
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "HEAD", headers: { "User-Agent": "Bait/0.1" } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return headSize(new URL(res.headers.location, url).toString(), redirects + 1).then(resolve);
        }
        res.resume();
        resolve(Number(res.headers["content-length"] || 0));
      },
    );
    req.setTimeout(8000, () => req.destroy());
    req.on("error", () => resolve(0));
    req.end();
  });
}

function downloadOnce(url, dest, onProgress, redirects = 0, opts = {}) {
  const minBps = (Number(opts.minMbps) > 0 ? Number(opts.minMbps) : 0.5) * 1048576;
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error("слишком много перенаправлений"));
    const u = new URL(url);
    const have = Math.max(0, fileSize(dest));
    const headers = { "User-Agent": "Bait/0.1" };
    if (have > 0) headers.Range = "bytes=" + have + "-";
    let switched = false;
    const fail = (e) => { if (!switched) reject(e); };
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "GET", headers },
      (res) => {
        const code = res.statusCode;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return downloadOnce(next, dest, onProgress, redirects + 1, opts).then(resolve, reject);
        }
        if (code === 416) {
          // сервер считает, что файл уже полный, но он мог быть битым — качаем заново
          res.resume();
          rm(dest);
          if (redirects > 6) return reject(new Error("HTTP 416"));
          return downloadOnce(url, dest, onProgress, redirects + 1, opts).then(resolve, reject);
        }
        if (code !== 200 && code !== 206) {
          res.resume();
          return reject(new Error("HTTP " + code));
        }
        const total = Number(res.headers["content-length"] || 0) + (code === 206 ? have : 0);
        let got = code === 206 ? have : 0;
        if (code === 200) {
          // сервер не умеет докачку — начинаем заново
          try {
            fs.unlinkSync(dest);
          } catch {}
          got = 0;
        }
        const got0 = got;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const ws = fs.createWriteStream(dest, { flags: code === 206 ? "a" : "w" });
        const t0 = Date.now();
        let last = Date.now();
        let lastBytes = got;
        let probeDone = false;
        res.on("data", (chunk) => {
          got += chunk.length;
          const now = Date.now();
          if (onProgress && (now - last > 400)) {
            const speed = (got - lastBytes) / ((now - last) / 1000) / (1024 * 1024);
            onProgress({ got, total, speed });
            last = now;
            lastBytes = got;
          }
          // медленный GitHub: за первые секунды замеряем скорость и уходим на зеркало
          if (opts.mirrorUrl && !probeDone && !switched) {
            const downloaded = got - got0;
            const sec = Math.max(0.2, (now - t0) / 1000);
            const avg = downloaded / sec;
            if (sec >= 2.5 && downloaded >= 200000 && downloaded <= 12 * 1048576 && avg < minBps) {
              switched = true;
              req.destroy();
              ws.destroy();
              rm(dest);
              if (opts.onSwitch) opts.onSwitch(avg / 1048576);
              return downloadOnce(opts.mirrorUrl, dest, onProgress, 0, { ...opts, mirrorUrl: "" }).then(resolve, reject);
            }
            if (sec >= 4.5 || downloaded > 12 * 1048576) probeDone = true;
          }
        });
        res.pipe(ws);
        ws.on("finish", () => {
          ws.close(() => {
            if (switched) return;
            // поток мог оборваться на середине — это не «готово», а повод докачать
            if (total && got < total) return reject(new Error("скачивание оборвалось"));
            resolve({ got, total });
          });
        });
        ws.on("error", fail);
        res.on("error", fail);
      },
    );
    req.on("error", fail);
    // без таймаута зависшее соединение держало обновление бесконечно
    req.setTimeout(45000, () => req.destroy(new Error("таймаут загрузки")));
    req.end();
  });
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    const s = fs.createReadStream(file);
    s.on("data", (c) => h.update(c));
    s.on("end", () => resolve(h.digest("hex")));
    s.on("error", reject);
  });
}

function unzip(zip, dest) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(dest, { recursive: true });
    const p = spawn(TAR, ["-xf", zip, "-C", dest], { windowsHide: true });
    let err = "";
    p.stderr.on("data", (c) => (err += c.toString("utf8")));
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("tar: " + (err.trim() || code)))));
  });
}

function create(config, manifest, hooks = {}) {
  const root = config.root;
  const log = hooks.log || (() => {});
  // hooks.progress оставлен для совместимости, прогресс идёт через onProgress
  const push = hooks.progress || (() => {});

  const parts = manifest.parts || {};
  const components = manifest.components || {};
  const cache = cacheDir();

  // версии установленных частей: data\components-versions.json
  const versionsFile = path.join(root, "data", "components-versions.json");
  function readVersions() {
    try {
      const j = JSON.parse(fs.readFileSync(versionsFile, "utf8"));
      return j && typeof j === "object" ? j : {};
    } catch {
      return {};
    }
  }
  const installed = readVersions();
  // первый запуск: считаем, что установлено ровно то, что в текущем манифесте
  if (!Object.keys(installed).length) {
    for (const [cid, cc] of Object.entries(components)) {
      if (!isReady(cid)) continue;
      for (const pid of cc.parts || []) {
        const p = parts[pid];
        if (p && p.version) installed[pid] = { version: String(p.version), at: new Date().toISOString() };
      }
    }
    if (Object.keys(installed).length) saveVersions();
  }
  // запись о какой-то части потерялась, но часть установлена — берём версию из текущего манифеста
  {
    let filled = false;
    for (const [cid, cc] of Object.entries(components)) {
      if (!isReady(cid)) continue;
      for (const pid of cc.parts || []) {
        if (installed[pid] && installed[pid].version) continue;
        const p = parts[pid];
        if (p && p.version) {
          installed[pid] = { version: String(p.version), at: new Date().toISOString() };
          filled = true;
        }
      }
    }
    if (filled) saveVersions();
  }
  function saveVersions() {
    try {
      fs.mkdirSync(path.dirname(versionsFile), { recursive: true });
      fs.writeFileSync(versionsFile, JSON.stringify(installed, null, 2), "utf8");
    } catch {}
  }

  // сравнение версий: "b12376" > "b12000", "0.22" > "0.21", "2026.11" > "2025.12"
  function cmpVersion(a, b) {
    const na = String(a || "").match(/\d+/g) || [];
    const nb = String(b || "").match(/\d+/g) || [];
    const n = Math.max(na.length, nb.length);
    for (let i = 0; i < n; i++) {
      const x = parseInt(na[i] || "0", 10);
      const y = parseInt(nb[i] || "0", 10);
      if (x !== y) return x < y ? -1 : 1;
    }
    return String(a || "") === String(b || "") ? 0 : 1;
  }

  function installedVersion(pid) {
    return (installed[pid] && installed[pid].version) || "";
  }

  // понятные названия частей для окна обновлений
  const PART_TITLES = {
    "engine-cpu": "движок (процессор)",
    "engine-cuda": "движок (видеокарта NVIDIA)",
    "cudart-cuda": "библиотеки CUDA",
    "python-embed": "Python",
    "vosk-model": "русская модель распознавания",
    "vosk-model-en": "английская модель распознавания",
    "voice-pkgs": "библиотеки голоса",
    "silero-hub": "нейроголос Silero",
    "univer-cli": "офис Univer",
  };

  // что можно обновить: сравниваем удалённый манифест с тем, что установлено
  function updates(remote) {
    const rp = (remote && remote.parts) || {};
    const out = [];
    for (const [id, c] of Object.entries(components)) {
      if (!isReady(id)) continue; // не установлено — это не обновление, а первая докачка
      const list = (c.parts || []).filter((pid) => rp[pid] && rp[pid].version);
      const newer = list.filter((pid) => {
        const cur = installedVersion(pid);
        return cmpVersion(rp[pid].version, cur) > 0;
      });
      if (newer.length) {
        out.push({
          id,
          title: c.title || id,
          parts: newer.map((pid) => ({
            id: pid,
            title: PART_TITLES[pid] || pid,
            from: installedVersion(pid) || "устаревшая версия",
            to: String(rp[pid].version),
            size: Number(rp[pid].size) || 0,
          })),
        });
      }
    }
    return out;
  }

  function isReady(id) {
    const c = components[id];
    if (!c) return false;
    if (c.ready && c.ready.length) {
      return c.ready.every((rel) => fs.existsSync(path.join(root, rel)));
    }
    return false;
  }

  function missingSize(ids) {
    let total = 0;
    for (const id of ids) {
      const c = components[id];
      if (!c || isReady(id)) continue;
      for (const pid of c.parts || []) {
        const p = parts[pid];
        if (p) total += Number(p.size) || 0;
      }
    }
    return total;
  }

  async function fetchPart(pid, onPart, mParts, opts = {}) {
    const p = (mParts || parts)[pid];
    if (!p) throw new Error("нет описания части " + pid);
    const dest = path.join(cache, p.file);
    const wantSize = Number(p.size) || 0;
    const mirrors = Array.isArray(p.mirrors) ? p.mirrors.filter((u) => /^https?:\/\//i.test(u)) : [];
    const mirrorUrl = opts.mirrorEnabled === false ? "" : (mirrors[0] || String(p.mirror_url || p.disk_url || ""));
    const dlOpts = {
      mirrorUrl,
      minMbps: opts.mirrorMinMbps,
      onSwitch: (mbps) => {
        log("низкая скорость с основного источника (" + mbps.toFixed(2) + " МБ/с) — переключаюсь на зеркало");
        if (onPart) onPart({ switched: true, got: 0, total: wantSize, speed: 0 }, p);
      },
    };
    const sizeOk = () => (wantSize ? fileSize(dest) === wantSize : fileSize(dest) > 0);
    const sumOk = async () => !p.sha256 || (await sha256(dest)) === p.sha256;

    // Уже скачанный файл берём только если он целый. Раньше проверялся лишь размер:
    // битый файл того же размера сразу давал «контрольная сумма не сошлась»,
    // и обновление стояло, пока пользователь не нажмёт кнопку ещё раз.
    if (sizeOk() && (await sumOk())) return dest;
    rm(dest);

    const urls = p.urls || [];
    let lastErr = null;
    for (const url of urls) {
      // Резервная ссылка может указывать на другую версию: качать её бессмысленно
      const head = await headSize(url);
      if (wantSize && head > 0 && head !== wantSize) {
        log("пропускаю источник (отдаёт другой файл: " + head + " вместо " + wantSize + " байт)");
        continue;
      }
      // обрыв, таймаут или неверный файл — пробуем ещё раз с докачкой
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          log("качаю " + p.file + " с " + new URL(url).hostname + (attempt > 1 ? " (попытка " + attempt + ")" : ""));
          await downloadOnce(url, dest, (pr) => onPart && onPart(pr, p), 0, dlOpts);
        } catch (e) {
          lastErr = e;
          log("загрузка не удалась: " + (e.message || e));
          if (attempt < 3) await sleep(1000 * attempt);
          continue;
        }
        if (!sizeOk()) {
          lastErr = new Error("размер не совпал: " + p.file);
          rm(dest);
          continue;
        }
        if (!(await sumOk())) {
          lastErr = new Error("контрольная сумма не сошлась: " + p.file);
          rm(dest);
          continue; // скачать заново, а не падать сразу
        }
        return dest;
      }
      rm(dest);
    }
    throw lastErr || new Error("не удалось скачать " + p.file);
  }

  async function install(id, onProgress, opts) {
    // opts.manifest — свежий манифест из интернета: при обновлении берём
    // новые адреса и версии оттуда, а не из копии, вшитой в программу
    const m = (opts && opts.manifest) || manifest;
    const mParts = m.parts || parts;
    const c = (m.components || components)[id];
    if (!c) return false;
    if (isReady(id) && !(opts && opts.force)) return true;
    const list = c.parts || [];
    const totals = list.map((pid) => Number((mParts[pid] || {}).size) || 0);
    const all = totals.reduce((a, b) => a + b, 0);
    let done = 0;
    for (let i = 0; i < list.length; i++) {
      const pid = list[i];
      const p = mParts[pid];
      if (!p) {
        log("в новом манифесте нет части " + pid + ", пропускаю");
        continue;
      }
      const base = done;
      const zip = await fetchPart(pid, (pr) => {
        if (!onProgress) return;
        const pct = all ? Math.min(99, Math.round(((base + (pr.got || 0)) / all) * 100)) : 0;
        onProgress({
          id,
          title: c.title,
          pct,
          speed: pr.speed || 0,
          got: base + (pr.got || 0),
          total: all,
          text: pr.switched ? "переключаюсь на зеркало (низкая скорость)" : "",
        });
      }, mParts, opts);
      const dest = path.join(root, p.dest || ".");
      if (onProgress) {
        onProgress({
          id,
          title: c.title,
          pct: all ? Math.round((done / all) * 100) : 0,
          speed: 0,
          got: done,
          total: all,
          text: "распаковываю " + (c.title || id),
        });
      }
      await unzip(zip, dest);
      // переименование делаем ДО записи файлов-маркеров: иначе rename снесёт маркер
      if (p.rename && p.rename.from) {
        const from = path.join(dest, p.rename.from);
        const to = path.join(dest, p.rename.to);
        if (fs.existsSync(from)) {
          rm(to);
          try {
            fs.renameSync(from, to);
          } catch (e) {
            log("не удалось переименовать: " + e.message);
          }
        }
      }
      // некоторые архивы нужно донастроить сразу после распаковки
      for (const w of p.write || []) {
        try {
          const target = path.join(dest, w.path);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, w.text, "utf8");
        } catch (e) {
          log("не удалось записать " + w.path + ": " + e.message);
        }
      }
      if (p.rename && p.rename.from) {
        const from = path.join(dest, p.rename.from);
        const to = path.join(dest, p.rename.to);
        if (fs.existsSync(from)) {
          rm(to);
          try {
            fs.renameSync(from, to);
          } catch (e) {
            log("не удалось переименовать: " + e.message);
          }
        }
      }
      if (p.version) {
        installed[pid] = { version: String(p.version), at: new Date().toISOString() };
        saveVersions();
      }
      done += Number(p.size) || 0;
      if (onProgress) onProgress({ id, title: c.title, pct: Math.round((done / all) * 100), speed: 0, got: done, total: all });
    }
    // маркер готовности
    const markerDir = path.join(root, c.marker || ".");
    try {
      fs.mkdirSync(markerDir, { recursive: true });
      fs.writeFileSync(path.join(markerDir, ".bait-" + id), new Date().toISOString(), "utf8");
    } catch {}
    return isReady(id);
  }

  async function ensure(ids, onProgress) {
    const todo = ids.filter((id) => !isReady(id));
    if (!todo.length) return true;
    for (const id of todo) {
      if (onProgress) {
        onProgress({ id, title: components[id].title, pct: 0, speed: 0, got: 0, total: 0, text: "качаю " + (components[id].title || id) });
      }
      await install(id, onProgress);
    }
    return ids.every((id) => isReady(id));
  }

  async function pickEngine() {
    return (await hasNvidia()) ? "engine-cuda" : "engine-cpu";
  }

  return {
    isReady,
    missingSize,
    install,
    ensure,
    pickEngine,
    hasNvidia,
    parts,
    components,
    cache,
    updates,
    installedVersion,
    cmpVersion,
    versionsFile,
  };
}

module.exports = { create, hasNvidia, cacheDir };
