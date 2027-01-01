// updates.js — проверка и установка обновлений Байта и его компонентов.
//
// Источники:
//   update.json      — версия самого Байта (GitHub, репозиторий ZyxelCat/Bait)
//   components.json  — версии движка, библиотек, моделей и офиса
//
// Всё сетевое — с таймаутом и без падений: не ответил сервер, значит просто
// пропускаем проверку (как будто обновлений нет).
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const crypto = require("crypto");
const { spawn } = require("child_process");

const APP_REPO = "ZyxelCat/Bait";
const DEFAULT_APP_FEED = "https://raw.githubusercontent.com/ZyxelCat/Bait/main/update.json";
const DEFAULT_COMPONENTS_FEED = "https://raw.githubusercontent.com/ZyxelCat/Bait/main/components.json";
// если скорость с основного источника ниже этого порога — пробуем зеркало (Яндекс Диск)
const DEFAULT_MIRROR_MIN_MBPS = 0.5;

function cmpVersion(a, b) {
  const na = String(a || "").match(/\d+/g) || [];
  const nb = String(b || "").match(/\d+/g) || [];
  const n = Math.max(na.length, nb.length);
  for (let i = 0; i < n; i++) {
    const x = parseInt(na[i] || "0", 10);
    const y = parseInt(nb[i] || "0", 10);
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function isNewer(a, b) {
  return cmpVersion(a, b) > 0;
}

// JSON по ссылке (http/https) или из локального файла
async function readJson(src, timeoutMs = 8000) {
  const u = String(src || "").trim();
  if (!u) throw new Error("адрес не задан");
  if (!/^https?:\/\//i.test(u)) {
    const text = fs.readFileSync(u.replace(/^file:\/\//i, ""), "utf8");
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  }
  const res = await fetch(u, {
    cache: "no-store",
    headers: { "User-Agent": "Bait-Updater" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const text = await res.text();
  return JSON.parse(text.replace(/^\uFEFF/, ""));
}

function fileSize(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return -1;
  }
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    const s = fs.createReadStream(file);
    s.on("data", (d) => h.update(d));
    s.on("error", reject);
    s.on("end", () => resolve(h.digest("hex")));
  });
}

function download(url, dest, onProgress, opts = {}) {
  const o = typeof opts === "number" ? { redirects: opts } : (opts || {});
  const redirects = o.redirects || 0;
  const minBps = (Number(o.minMbps) > 0 ? Number(o.minMbps) : DEFAULT_MIRROR_MIN_MBPS) * 1048576;
  return new Promise((resolve, reject) => {
    let mod;
    try {
      mod = new URL(url).protocol === "https:" ? https : http;
    } catch {
      return reject(new Error("плохой адрес"));
    }
    let switched = false;
    const fail = (e) => { if (!switched) reject(e); };
    const req = mod.get(url, { headers: { "User-Agent": "Bait-Updater" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return download(next, dest, onProgress, { ...o, redirects: redirects + 1 }).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error("HTTP " + res.statusCode));
      }
      const total = Number(res.headers["content-length"]) || 0;
      const out = fs.createWriteStream(dest);
      let got = 0;
      const t0 = Date.now();
      let last = 0;
      let probeDone = false;
      res.on("data", (c) => {
        got += c.length;
        const now = Date.now();
        if (onProgress && (now - last > 200 || got === total)) {
          last = now;
          const sec = Math.max(0.2, (now - t0) / 1000);
          onProgress({ pct: total ? Math.min(99, Math.round((got / total) * 100)) : 0, speed: got / sec, got, total });
        }
        // первые несколько секунд замеряем скорость; при медленном GitHub уходим на зеркало
        if (o.mirrorUrl && !probeDone && !switched) {
          const sec = (now - t0) / 1000;
          const avg = got / Math.max(0.2, sec);
          if (sec >= 2.5 && got >= 200000 && got <= 12 * 1048576 && avg < minBps) {
            switched = true;
            req.destroy();
            out.destroy();
            try { fs.unlinkSync(dest); } catch {}
            if (o.onSwitch) o.onSwitch(avg / 1048576);
            return download(o.mirrorUrl, dest, onProgress, { ...o, mirrorUrl: "", redirects: 0 }).then(resolve, reject);
          }
          if (sec >= 4.5 || got > 12 * 1048576) probeDone = true;
        }
      });
      res.on("error", fail);
      out.on("error", fail);
      out.on("finish", () => out.close(() => { if (!switched) resolve(dest); }));
      res.pipe(out);
    });
    req.on("error", fail);
    req.setTimeout(60000, () => req.destroy(new Error("таймаут загрузки")));
  });
}

// размер файла по ссылке (Content-Length), 0 если не узнали — не критично
async function remoteSize(url, timeoutMs = 8000) {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": "Bait-Updater" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return 0;
    const n = Number(res.headers.get("content-length"));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

// проверка версии Байта по update.json
async function checkApp(current, feed) {
  const src = feed || DEFAULT_APP_FEED;
  const j = await readJson(src);
  const version = String((j && j.version) || "");
  if (!version) return { current, available: false, reason: "в источнике нет версии" };
  const available = isNewer(version, current);
  const url = String(j.url || "");
  // сколько придётся скачать: спрашиваем размер установщика (только если обновление есть)
  const size = available && url ? await remoteSize(url) : 0;
  return {
    current,
    latest: version,
    available,
    url,
    size,
    notes: String(j.notes || ""),
    sha256: String(j.sha256 || ""),
    mirrorUrl: String(j.mirror_url || j.disk_url || ""),
  };
}

// проверка версий компонентов
async function checkComponents(comps, feed) {
  const remote = await readJson(feed || DEFAULT_COMPONENTS_FEED);
  if (!remote || !remote.parts || !remote.components) throw new Error("манифест компонентов пуст");
  return comps.updates(remote);
}

module.exports = {
  APP_REPO,
  DEFAULT_APP_FEED,
  DEFAULT_COMPONENTS_FEED,
  DEFAULT_MIRROR_MIN_MBPS,
  cmpVersion,
  isNewer,
  readJson,
  download,
  sha256,
  fileSize,
  remoteSize,
  checkApp,
  checkComponents,
};
