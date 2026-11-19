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
function downloadOnce(url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error("слишком много перенаправлений"));
    const u = new URL(url);
    const have = Math.max(0, fileSize(dest));
    const headers = { "User-Agent": "Bait/0.1" };
    if (have > 0) headers.Range = "bytes=" + have + "-";
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "GET", headers },
      (res) => {
        const code = res.statusCode;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return downloadOnce(next, dest, onProgress, redirects + 1).then(resolve, reject);
        }
        if (code === 416) {
          res.resume();
          return resolve({ resumed: true });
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
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const ws = fs.createWriteStream(dest, { flags: code === 206 ? "a" : "w" });
        let last = Date.now();
        let lastBytes = got;
        res.on("data", (chunk) => {
          got += chunk.length;
          if (onProgress) {
            const now = Date.now();
            if (now - last > 400) {
              const speed = (got - lastBytes) / ((now - last) / 1000) / (1024 * 1024);
              onProgress({ got, total, speed });
              last = now;
              lastBytes = got;
            }
          }
        });
        res.pipe(ws);
        ws.on("finish", () => {
          ws.close(() => resolve({ got, total }));
        });
        ws.on("error", reject);
        res.on("error", reject);
      },
    );
    req.on("error", reject);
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

  async function fetchPart(pid, onPart) {
    const p = parts[pid];
    if (!p) throw new Error("нет описания части " + pid);
    const dest = path.join(cache, p.file);
    const good = fileSize(dest) === Number(p.size);
    if (!good) {
      // битый или недокачанный файл — докачиваем или качаем заново
      const urls = p.urls || [];
      let err = null;
      for (const url of urls) {
        try {
          log("качаю " + p.file + " с " + new URL(url).hostname);
          await downloadOnce(url, dest, (pr) => onPart && onPart(pr, p));
          if (fileSize(dest) === Number(p.size)) {
            err = null;
            break;
          }
          err = new Error("размер не совпал");
          rm(dest);
        } catch (e) {
          err = e;
          log("источник не ответил: " + (e.message || e));
          rm(dest);
        }
      }
      if (err) throw err;
    }
    const sum = await sha256(dest);
    if (p.sha256 && sum !== p.sha256) {
      rm(dest);
      throw new Error("контрольная сумма не сошлась: " + p.file);
    }
    return dest;
  }

  async function install(id, onProgress) {
    const c = components[id];
    if (!c) return false;
    if (isReady(id)) return true;
    const list = c.parts || [];
    const totals = list.map((pid) => Number((parts[pid] || {}).size) || 0);
    const all = totals.reduce((a, b) => a + b, 0);
    let done = 0;
    for (let i = 0; i < list.length; i++) {
      const pid = list[i];
      const p = parts[pid];
      const base = done;
      const zip = await fetchPart(pid, (pr) => {
        if (!onProgress) return;
        const pct = all ? Math.min(99, Math.round(((base + (pr.got || 0)) / all) * 100)) : 0;
        onProgress({ id, title: c.title, pct, speed: pr.speed || 0, got: base + (pr.got || 0), total: all });
      });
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

  return { isReady, missingSize, install, ensure, pickEngine, hasNvidia, parts, components, cache };
}

module.exports = { create, hasNvidia, cacheDir };
