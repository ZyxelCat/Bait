// songs.js — музыка Байта: свободная музыка (Audius, Internet Archive) и своя папка.
//
// Два источника:
//   • «свободная музыка» — легальные открытые треки: Audius (если сеть его пускает)
//     и Internet Archive (всегда доступен, public domain / Creative Commons);
//   • «моя папка» — mp3/ogg/flac с компьютера пользователя. Байт их только читает:
//     ничего не скачивает и не распространяет, поэтому ответственность за содержимое
//     папки лежит на пользователе (как у любого обычного плеера).
const fs = require("fs");
const path = require("path");
const https = require("https");
const { pathToFileURL, fileURLToPath } = require("url");

const AUDIO_EXT = new Set([".mp3", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac", ".wav", ".webm"]);
const AUDIUS_API = "https://api.audius.co";
const ARCHIVE = "https://archive.org";
const UA = "Bait/0.1 (local music player)";

function httpJson(url, timeoutMs = 15000, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 4) return reject(new Error("слишком много перенаправлений"));
    let u;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error("плохой адрес"));
    }
    const mod = u.protocol === "http:" ? require("http") : https;
    const req = mod.get(url, { headers: { "User-Agent": UA, Accept: "application/json" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return httpJson(new URL(res.headers.location, url).toString(), timeoutMs, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode === 403) {
        res.resume();
        return reject(new Error("источник блокирует запросы из твоей сети (HTTP 403)"));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error("HTTP " + res.statusCode));
      }
      let d = "";
      res.setEncoding("utf8");
      res.on("data", (c) => {
        d += c;
        if (d.length > 8 * 1024 * 1024) req.destroy(new Error("ответ слишком большой"));
      });
      res.on("end", () => {
        try {
          resolve(JSON.parse(d));
        } catch {
          reject(new Error("источник ответил не JSON"));
        }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("источник не ответил")));
    req.on("error", reject);
  });
}

function str(v) {
  return String(v == null ? "" : v).trim();
}

// ---------- похожесть названий (для «может, ты имел в виду…») ----------
function norm(s) {
  return str(s)
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bigrams(s) {
  const t = norm(s).replace(/ /g, "");
  const out = new Map();
  for (let i = 0; i < t.length - 1; i++) {
    const k = t.slice(i, i + 2);
    out.set(k, (out.get(k) || 0) + 1);
  }
  return out;
}

function dice(a, b) {
  const A = bigrams(a);
  const B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  let total = 0;
  for (const [k, n] of A) {
    total += n;
    const m = B.get(k);
    if (m) hit += Math.min(n, m);
  }
  for (const n of B.values()) total += n;
  return (2 * hit) / total;
}

function similar(query, track) {
  const q = norm(query);
  const full = norm(track.artist + " " + track.title);
  const byTitle = dice(q, track.title);
  const byFull = dice(q, full);
  // слова запроса, которые есть в строке — тоже неплохой признак
  const words = q.split(" ").filter((w) => w.length > 2);
  const inText = words.length ? words.filter((w) => full.includes(w)).length / words.length : 0;
  return Math.max(byTitle, byFull, inText * 0.8);
}

// ---------- Audius ----------
const audius = { host: "", checkedAt: 0, error: "" };

async function audiusHost() {
  if (audius.host && Date.now() - audius.checkedAt < 30 * 60 * 1000) return audius.host;
  const j = await httpJson(AUDIUS_API, 12000);
  const list = Array.isArray(j && j.data) ? j.data : [];
  const host = list.find((h) => /^https:\/\//.test(String(h)));
  if (!host) throw new Error("Audius не отдал адрес сервиса");
  audius.host = host;
  audius.checkedAt = Date.now();
  audius.error = "";
  return host;
}

async function audiusSearch(query, limit = 8) {
  const q = str(query);
  if (!q) return [];
  const host = await audiusHost();
  const url = host + "/v1/tracks/search?query=" + encodeURIComponent(q) + "&app_name=Bait&limit=" + Math.max(1, Math.min(20, limit));
  const j = await httpJson(url, 15000);
  const list = Array.isArray(j && j.data) ? j.data : [];
  return list
    .filter((t) => t && t.id && t.title)
    .map((t) => ({
      id: "audius:" + t.id,
      source: "audius",
      title: str(t.title),
      artist: str((t.user && (t.user.name || t.user.handle)) || ""),
      duration: Number(t.duration) || 0,
      art: str((t.artwork && (t.artwork["480x480"] || t.artwork["150x150"])) || ""),
      page: t.permalink ? "https://audius.co" + String(t.permalink) : "",
      url: host + "/v1/tracks/" + encodeURIComponent(t.id) + "/stream?app_name=Bait",
    }));
}

// ---------- Internet Archive (открытая музыка, public domain / CC) ----------
async function archiveSearch(query, limit = 6) {
  const q = str(query);
  if (!q) return [];
  const safe = q.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  const want = Math.max(1, Math.min(20, limit));
  const fl = ["identifier", "title", "creator", "year"].map((f) => "fl[]=" + encodeURIComponent(f)).join("&");
  const search =
    ARCHIVE +
    "/advancedsearch.php?q=" +
    encodeURIComponent('(title:("' + safe + '") OR creator:("' + safe + '")) AND mediatype:(audio) AND -collection:(podcasts)') +
    "&" +
    fl +
    "&rows=40&page=1&output=json";
  const j = await httpJson(search, 20000);
  const docs = (j && j.response && Array.isArray(j.response.docs) && j.response.docs) || [];
  const out = [];
  let checked = 0;
  for (const d of docs) {
    if (out.length >= Math.max(want * 2, 8) || checked >= 20) break;
    const id = str(d.identifier);
    if (!id) continue;
    checked++;
    try {
      const meta = await httpJson(ARCHIVE + "/metadata/" + encodeURIComponent(id), 20000);
      const files = Array.isArray(meta && meta.files) ? meta.files : [];
      const audioFiles = files.filter((f) => /\.(mp3|ogg|oga|m4a|opus|flac)$/i.test(str(f.name)));
      const audio = audioFiles.find((f) => /\.mp3$/i.test(str(f.name))) || audioFiles[0];
      if (!audio) continue;
      // радиошоу и лекции длятся часами: песня — это минуты
      const len = Number(audio.length) || 0;
      if (len && (len < 45 || len > 1200)) continue;
      // заголовок релиза часто «альбом (год)»: для сборника берём имя файла
      const fileTitle = str(audio.name)
        .split("/")
        .pop()
        .replace(/\.[^.]+$/, "")
        .replace(/^\d+[.\-_\s]+/, "")
        .trim();
      const title = audioFiles.length > 2 && fileTitle ? fileTitle : str(d.title) || fileTitle || str(audio.name);
      const md = (meta && meta.metadata) || {};
      const creator =
        str(Array.isArray(md.creator) ? md.creator[0] : md.creator) ||
        str(Array.isArray(d.creator) ? d.creator[0] : d.creator);
      out.push({
        id: "archive:" + id + "/" + str(audio.name),
        source: "archive",
        title,
        artist: creator,
        duration: len ? Math.round(len) : 0,
        art: ARCHIVE + "/services/img/" + encodeURIComponent(id),
        page: ARCHIVE + "/details/" + encodeURIComponent(id),
        url: ARCHIVE + "/download/" + encodeURIComponent(id) + "/" + str(audio.name).split("/").map(encodeURIComponent).join("/"),
      });
    } catch {
      // один битый элемент не должен ломать весь поиск
    }
  }
  // архив сортирует выдачу как попало: поднимаем наверх то, где совпал
  // исполнитель/название, и отбрасываем треки с названием из одних цифр
  const qn = norm(q);
  const qWords = qn.split(/\s+/).filter(Boolean);
  const score = (t) => {
    const artist = norm(t.artist);
    const title = norm(t.title);
    const hay = artist + " " + title;
    let s = 0;
    for (const w of qWords) if (hay.includes(w)) s += 1;
    if (artist && artist === qn) s += 2.5;
    else if (artist && artist.includes(qn)) s += 1.5;
    if (title === qn) s += 1.5;
    if (!/[a-zа-яё]/i.test(t.title || "")) s -= 2;
    return s;
  };
  out.sort((a, b) => score(b) - score(a));
  return out.slice(0, want);
}

// ---------- своя папка ----------
const AUDIO_DONE = new Map(); // file -> { mtime, size, title, artist, bitrate, duration }

// битрейт (кбит/с) и длительность mp3 по первому кадру — для заголовка и списка треков
const MP3_BR_V1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MP3_BR_V2L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MP3_SR = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 2.5: [11025, 12000, 8000] };

function mp3Info(file) {
  // формат определяем только у mp3: в aac/ogg похожие байты дают ложный кадр
  if (path.extname(String(file)).toLowerCase() !== ".mp3") return { bitrate: 0, duration: 0 };
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(10);
    fs.readSync(fd, head, 0, 10, 0);
    let off = 0;
    if (head.toString("latin1", 0, 3) === "ID3") {
      const tagSize = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
      off = 10 + Math.max(0, tagSize);
    }
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, off);
    for (let i = 0; i + 4 <= n; i++) {
      if (buf[i] !== 0xff) continue;
      const b1 = buf[i + 1];
      if ((b1 & 0xe0) !== 0xe0) continue;
      const verBits = (b1 >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
      const layerBits = (b1 >> 1) & 3; // 1 = Layer III (mp3)
      if (verBits === 1 || layerBits !== 1) continue;
      const b2 = buf[i + 2];
      const brIdx = (b2 >> 4) & 0xf;
      const srIdx = (b2 >> 2) & 3;
      if (brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
      const ver = verBits === 3 ? 1 : verBits === 2 ? 2 : 2.5;
      const bitrate = (ver === 1 ? MP3_BR_V1L3 : MP3_BR_V2L3)[brIdx];
      const sr = MP3_SR[ver][srIdx];
      if (!bitrate || !sr) continue;
      const audioBytes = Math.max(0, size - off);
      return { bitrate, duration: Math.round((audioBytes * 8) / (bitrate * 1000)) };
    }
    return { bitrate: 0, duration: 0 };
  } catch {
    return { bitrate: 0, duration: 0 };
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

// длительность и битрейт aac (ADTS): идём по кадрам и складываем сэмплы
function aacInfo(file) {
  if (path.extname(String(file)).toLowerCase() !== ".aac") return { bitrate: 0, duration: 0 };
  const SR = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  try {
    const buf = fs.readFileSync(file);
    let p = 0;
    if (buf.length >= 10 && buf.toString("latin1", 0, 3) === "ID3") {
      const tagSize = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
      p = 10 + Math.max(0, tagSize);
    }
    const syncAt = (k) => k + 6 < buf.length && buf[k] === 0xff && (buf[k + 1] & 0xf6) === 0xf0;
    let samples = 0;
    let frames = 0;
    let sr = 0;
    let i = p;
    while (i + 7 <= buf.length) {
      if (!syncAt(i)) {
        i++;
        continue;
      }
      const srIdx = (buf[i + 2] >> 2) & 0x0f;
      if (srIdx >= 13) {
        i++;
        continue;
      }
      const frameLen = ((buf[i + 3] & 0x03) << 11) | (buf[i + 4] << 3) | ((buf[i + 5] >> 5) & 0x07);
      if (frameLen < 7 || i + frameLen > buf.length) {
        i++;
        continue;
      }
      const next = i + frameLen;
      const nextOk = next + 4 >= buf.length || syncAt(next) || buf.toString("latin1", next, next + 3) === "ID3" || buf.toString("latin1", next, next + 3) === "TAG";
      if (!nextOk) {
        i++;
        continue;
      }
      if (!sr) sr = SR[srIdx];
      const blocks = (buf[i + 6] & 0x03) + 1;
      samples += 1024 * blocks;
      frames++;
      i = next;
    }
    if (!frames || !sr) return { bitrate: 0, duration: 0 };
    const duration = samples / sr;
    const bitrate = duration > 0 ? Math.round((buf.length * 8) / (duration * 1000)) : 0;
    return { bitrate, duration: Math.round(duration) };
  } catch {
    return { bitrate: 0, duration: 0 };
  }
}

function decodeId3Text(buf) {
  if (!buf || !buf.length) return "";
  const enc = buf[0];
  let body = buf.slice(1);
  let text = "";
  try {
    if (enc === 0) text = body.toString("latin1");
    else if (enc === 3) text = body.toString("utf8");
    else {
      // UTF-16 (с BOM или big-endian)
      if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) body = body.slice(2);
      else if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
        body = Buffer.from(body).swap16();
        body = body.slice(2);
      }
      text = body.toString("utf16le");
    }
  } catch {
    return "";
  }
  return text.replace(/\u0000+/g, " ").replace(/\s+/g, " ").trim();
}

function readTags(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const head = Buffer.alloc(10);
    if (fs.readSync(fd, head, 0, 10, 0) < 10) return {};
    if (head.toString("latin1", 0, 3) !== "ID3") return {};
    const ver = head[3];
    const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
    const want = Math.min(Math.max(size, 0), 1024 * 1024);
    if (!want) return {};
    const buf = Buffer.alloc(want);
    fs.readSync(fd, buf, 0, want, 10);
    const out = {};
    let p = 0;
    while (p + 10 <= buf.length) {
      const id = buf.toString("latin1", p, p + 4);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      let fsz = (buf[p + 4] << 24) | (buf[p + 5] << 16) | (buf[p + 6] << 8) | buf[p + 7];
      if (ver === 4) fsz = (buf[p + 4] & 0x7f) * 0x200000 + (buf[p + 5] & 0x7f) * 0x4000 + (buf[p + 6] & 0x7f) * 0x80 + (buf[p + 7] & 0x7f);
      if (fsz <= 0 || p + 10 + fsz > buf.length) break;
      if (id === "TIT2" || id === "TPE1") out[id] = decodeId3Text(buf.slice(p + 10, p + 10 + fsz));
      p += 10 + fsz;
    }
    return { title: out.TIT2 || "", artist: out.TPE1 || "" };
  } catch {
    return {};
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function walk(dir, depth, out, limit) {
  if (depth > 6 || out.length >= limit) return;
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of list) {
    if (out.length >= limit) return;
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, depth + 1, out, limit);
    } else if (e.isFile() && AUDIO_EXT.has(path.extname(e.name).toLowerCase())) {
      out.push(full);
    }
  }
}

// ID3v1 без чтения всего файла: последние 128 байт через fd (последний seek + readSync)
function readId3v1Tail(file) {
  const out = { title: "", artist: "" };
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const st = fs.fstatSync(fd);
    if (st.size >= 128) {
      const buf = Buffer.alloc(128);
      const n = fs.readSync(fd, buf, 0, 128, st.size - 128);
      if (n >= 128 && buf.toString("latin1", 0, 3) === "TAG") {
        const t1 = buf.toString("latin1", 3, 33).replace(/[\x00\s]+$/g, "");
        const a1 = buf.toString("latin1", 33, 63).replace(/[\x00\s]+$/g, "");
        if (t1) out.title = t1;
        if (a1) out.artist = a1;
      }
    }
  } catch (e) {}
  try { if (fd !== undefined) fs.closeSync(fd); } catch (e) {}
  return out;
}
function trackFromFile(file) {
  let st = null;
  try {
    st = fs.statSync(file);
  } catch {}
  const base = path.basename(file, path.extname(file));
  const cached = AUDIO_DONE.get(file);
  let title = "";
  let artist = "";
  let bitrate = 0;
  let duration = 0;
  if (cached && st && cached.mtime === st.mtimeMs && cached.size === st.size) {
    title = cached.title;
    artist = cached.artist;
    bitrate = cached.bitrate || 0;
    duration = cached.duration || 0;
  } else {
    const tags = readTags(file);
    title = tags.title || "";
    artist = tags.artist || "";
    const info = path.extname(String(file)).toLowerCase() === ".aac" ? aacInfo(file) : mp3Info(file);
    bitrate = info.bitrate;
    duration = info.duration;
    if (st) AUDIO_DONE.set(file, { mtime: st.mtimeMs, size: st.size, title, artist, bitrate, duration });
  }
  if (!title) {
    // ID3v1: последние 128 байт 'TAG' (fd + последние 128 байт, без readFileSync всего файла)
    const i1 = readId3v1Tail(file);
    if (i1.title) title = i1.title;
    if (i1.artist) artist = artist || i1.artist;
  }
  // имя файла - только если title ВСЁ ЕЩЁ пустой (ID3v2 -> ID3v1 -> имя файла); artist из «И - Н» не перетирает artist тега
  if (!title) {
    const m = base.split(/\s+-\s+/);
    if (m.length >= 2) {
      artist = artist || m[0].trim();
      title = m.slice(1).join(" - ").trim();
    } else {
      title = base;
    }
  }
  const album = path.basename(path.dirname(file));
  return {
    id: "local:" + file,
    source: "local",
    title,
    artist: artist || album,
    album,
    duration,
    bitrate,
    art: "",
    page: "",
    url: pathToFileURL(file).href,
    path: file,
  };
}

function create(opts) {
  const dataDir = (opts && opts.dataDir) || process.cwd();
  const indexFile = path.join(dataDir, "music-index.json");
  const settings = { dir: "", files: [], at: 0 };

  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(indexFile, "utf8"));
      if (j && typeof j === "object") {
        settings.dir = str(j.dir);
        settings.files = Array.isArray(j.files) ? j.files.filter((f) => typeof f === "string") : [];
        settings.at = Number(j.at) || 0;
      }
    } catch {}
    return settings;
  }

  function save() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(indexFile, JSON.stringify(settings, null, 1), "utf8");
    } catch {}
  }

  load();

  function dirGet() {
    return { dir: settings.dir, count: settings.files.length, at: settings.at };
  }

  function dirSet(dir) {
    const d = str(dir);
    settings.dir = d && fs.existsSync(d) ? d : "";
    settings.files = [];
    settings.at = 0;
    save();
    return dirGet();
  }

  function scan() {
    if (!settings.dir || !fs.existsSync(settings.dir)) return { ok: false, error: "папка не выбрана", count: 0 };
    const files = [];
    walk(settings.dir, 0, files, 20000);
    settings.files = files;
    settings.at = Date.now();
    AUDIO_DONE.clear();
    save();
    return { ok: true, count: files.length, dir: settings.dir };
  }

  function localSearch(query, limit = 40) {
    const q = str(query);
    // индекс пуст, а папка выбрана — прочитать её один раз (иначе поиск всегда пустой)
    if (!settings.files.length && settings.dir) scan();
    const files = settings.files;
    const scored = [];
    for (const f of files) {
      const t = trackFromFile(f);
      const score = q ? similar(q, t) : 0;
      if (q && score < 0.34) continue;
      scored.push({ t, score });
    }
    scored.sort((a, b) => b.score - a.score || String(a.t.artist).localeCompare(String(b.t.artist), "ru"));
    return scored.slice(0, limit).map((x) => x.t);
  }

  async function search(source, query, limit) {
    const src = str(source) || "free";
    if (src === "local") return { ok: true, source: "local", tracks: localSearch(query, limit || 40) };
    if (src === "audius") {
      const tracks = await audiusSearch(query, limit || 8);
      return { ok: true, source: "audius", tracks };
    }
    if (src === "archive") {
      const tracks = await archiveSearch(query, limit || 6);
      return { ok: true, source: "archive", tracks };
    }
    // «свободная музыка»: сначала Audius, а если сеть его блокирует — открытый архив
    if (src === "free") {
      try {
        const tracks = await audiusSearch(query, limit || 8);
        if (tracks.length) return { ok: true, source: "audius", tracks };
      } catch (e) {
        // Audius отвечает 403 (Cloudflare) — это не ошибка пользователя
      }
      const tracks = await archiveSearch(query, Math.min(limit || 6, 6));
      return { ok: true, source: "archive", tracks, fallback: "audius недоступен, ищу в открытом архиве" };
    }
    return { ok: false, error: "неизвестный источник музыки" };
  }

  // самые похожие треки из списка — для «может, ты имел в виду…»
  function best(tracks, query, limit = 5) {
    const q = str(query);
    const list = (tracks || []).map((t) => ({ t, score: q ? similar(q, t) : 0 }));
    list.sort((a, b) => b.score - a.score);
    return list.slice(0, limit).map((x) => x.t);
  }

  return { dirGet, dirSet, scan, localSearch, search, best, similar, dice };
}

// ---------- разбор команды из чата/голоса ----------
// Солисты: «включи цой» на деле означает группу КИНО.
// dropRe — какие слова в запросе относятся к солисту (падежи по корню);
// если кроме солиста ничего не осталось — ищем по группе.
const SOLOISTS = [
  { re: /(цой|цоя|цою|цое|цоем)/, dropRe: /^(виктор[а-я]*|цо[йяюе][а-я]*)$/, group: "кино" },
  { re: /(шевчук|шевчука)/, dropRe: /^(шевчук[а-я]*|юри[йяюе][а-я]*)$/, group: "ддт" },
  { re: /(бутусов|бутусова)/, dropRe: /^(бутусов[а-я]*|вячеслав[а-я]*)$/, group: "наутилус помпилиус" },
  { re: /(лагутенко)/, dropRe: /^(лагутенко|иль[яюе]|илья)$/, group: "мумий тролль" },
  { re: /(летов|летова)/, dropRe: /^(летов[а-я]*|егор[а-я]*)$/, group: "гражданская оборона" },
  { re: /(кинчев|кинчева)/, dropRe: /^(кинчев[а-я]*|константин[а-я]*)$/, group: "алиса" },
  { re: /(горшенев|горшенева|горшок)/, dropRe: /^(горшенев[а-я]*|горшок|михаил[а-я]*)$/, group: "король и шут" },
  { re: /(науменко)/, dropRe: /^(науменко|майк)$/, group: "зоопарк" },
  { re: /(макаревич|макаревича)/, dropRe: /^(макаревич[а-я]*|андре[йяюе][а-я]*)$/, group: "машина времени" },
  { re: /(меркьюри|mercury|фредди)/, dropRe: /^(меркьюри|mercury|фредди|freddie)$/, group: "queen" },
  { re: /(леннон|lennon)/, dropRe: /^(леннон[а-я]*|lennon|джон[а-я]*|john)$/, group: "the beatles" },
  { re: /(маккартни|mccartney)/, dropRe: /^(маккартни|mccartney|пол[а-я]*|paul)$/, group: "the beatles" },
  { re: /(кобейн|cobain)/, dropRe: /^(кобейн[а-я]*|cobain|курт[а-я]*|kurt)$/, group: "nirvana" },
  { re: /(моррисси|morrissey)/, dropRe: /^(моррисси|morrissey)$/, group: "the smiths" },
  { re: /(хэтфилд|hetfield)/, dropRe: /^(хэтфилд[а-я]*|hetfield|джеймс[а-я]*)$/, group: "metallica" },
  { re: /(оззи|ozzy|осборн)/, dropRe: /^(оззи|ozzy|осборн[а-я]*)$/, group: "black sabbath" },
  { re: /(пресли|presley)/, dropRe: /^(пресли|presley|элвис[а-я]*|elvis)$/, group: "elvis presley" },
  { re: /(бибер|bieber)/, dropRe: /^(бибер[а-я]*|bieber|джастин[а-я]*|justin)$/, group: "justin bieber" },
  { re: /(джексон|jackson)/, dropRe: /^(джексон[а-я]*|jackson|майкл[а-я]*|michael)$/, group: "michael jackson" },
];

function soloistFix(t, q) {
  if (!q) return q;
  for (const s of SOLOISTS) {
    if (!s.re.test(t)) continue;
    const rest = q
      .split(/\s+/)
      .filter((w) => w && !s.dropRe.test(w))
      .join(" ")
      .trim();
    return rest || s.group;
  }
  return q;
}

function parseCommand(text, opts) {
  const allowControls = !!(opts && opts.controls);
  const raw = str(text);
  if (!raw) return null;
  const t = raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[!?.,;:…«»"']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const songWord = /(песн|трек|композиц|мелоди|исполнител|групп)/.test(t);
  // Управление плеером понимаем с явным словом «песня/трек», а если сейчас
  // играет музыка (allowControls) — ещё и по короткой команде без него.
  const controlPhrase = t.split(/\s+/).length <= 3;
  if (songWord || (allowControls && controlPhrase)) {
    if (/(следующ|дальше|next)/.test(t)) return { action: "next" };
    if (/(предыдущ|назад|prev)/.test(t)) return { action: "prev" };
    if (/(паузу|пауза|приостанов|stop|стоп|хватит)/.test(t)) return { action: "stop" };
    if (/(продолж|играй дальше|resume)/.test(t)) return { action: "resume" };
    if (/(громче|погромче)/.test(t)) return { action: "louder" };
    if (/(тише|потише)/.test(t)) return { action: "quieter" };
  }

  // Не музыка: радио, таймеры, файлы и обычные вопросы остаются модели
  const notMusic = /(радио|станц|волн|подкаст|новост|погод|будильник|таймер|напомин|приложен|программ|файл|видео|фильм|сериал|калькулятор|браузер|свет|кондиционер|телевизор)/.test(t);
  const question = /[?]/.test(raw) || /(^|\s)(расскажи|объясни|почему|зачем|сколько|кто|когда|где|как|что такое|помоги|подскажи)(\s|$)/.test(t);
  if (!songWord && (notMusic || question)) return null;

  const verb = /(включ|вруб|поставь|запусти|играй|сыграй|найди|найти|поищ|поиск|хочу|послушать|послушай)/.test(t);
  if (!verb) return null;
  // без слова «песня» нужен именно глагол включения или поиска:
  // «включи кино группа крови» — музыка, «хочу спать» — нет
  if (!songWord && !/(включ|вруб|поставь|запусти|играй|сыграй|найди|найти|поищ|поиск|послушать|послушай)/.test(t)) return null;

  // \b в JS не работает с кириллицей, поэтому убираем служебные слова по списку
  const DROP = new Set([
    "а", "ну", "давай", "пожалуйста", "мне",
    "включи", "включить", "включай", "вруби", "поставь", "запусти", "играй", "сыграй",
    "найди", "найти", "поищи", "поиск", "хочу", "послушать", "послушай",
    "песню", "песня", "песни", "песенку", "песенка", "трек", "трека", "треки",
    "композицию", "композиция", "мелодию", "мелодия", "исполнителя", "исполнитель",
    "группу", "группа", "группы", "группе", "группой", "группою", "групп",
    "какую-нибудь", "какую", "нибудь", "что-нибудь", "что",
    "свободную", "свободный", "свободная", "музыку", "музыка",
    "громче", "погромче", "тише", "потише",
  ]);
  let q = t
    .split(/\s+/)
    .filter((w) => w && !DROP.has(w))
    .join(" ")
    .trim();
  // «включи группу крови» — это песня КИНО, слово «группу» здесь не служебное
  if (/групп[а-я]*\s+кров/.test(t)) q = "группа крови";
  // солист вместо группы: «включи цой» → «кино», «включи цоя группа крови» → «группа крови»
  q = soloistFix(t, q);

  if (!q) return songWord || /музык/.test(t) ? { action: "focus" } : null;
  // без слова «песня» длинная фраза — скорее вопрос к модели, а не название
  if (!songWord && q.split(/\s+/).length > 8) return null;
  return { action: "play", query: q };
}

module.exports = {
  create,
  parseCommand,
  audiusSearch,
  archiveSearch,
  similar,
  dice,
  norm,
  AUDIO_EXT,
  mp3Info,
  httpJson,
  trackFromFile,
};


module.exports.scanPaths = function scanPaths(paths) {
  const out = [];
  const seenFiles = new Set();
  const addFile = (raw) => {
    let p = String(raw || "").trim().replace(/^"|"$/g, "");
    if (!p) return;
    if (/^file:\/\//i.test(p)) { try { p = fileURLToPath(p); } catch (e) {} }
    if (!p) return;
    const k = p.toLowerCase();
    if (seenFiles.has(k)) return;
    seenFiles.add(k);
    try {
      const t = trackFromFile(p);
      if (t && t.path) out.push(t);
    } catch (e) {}
  };
  const expandM3u = (f) => {
    let text = "";
    try { text = fs.readFileSync(f, "utf8"); } catch (e) { return false; }
    const dir = path.dirname(f);
    let got = false;
    for (const line of String(text || "").split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      let p = s;
      if (/^file:\/\//i.test(p)) { try { p = fileURLToPath(p); } catch (e) {} }
      else if (!/^(?:[a-z]:|[\\/])/i.test(p)) p = path.resolve(dir, p);
      if (AUDIO_EXT.has(path.extname(p).toLowerCase()) && fs.existsSync(p)) { addFile(p); got = true; }
    }
    return got;
  };
  const addPath = (raw) => {
    const p = String(raw || "").trim().replace(/^"|"$/g, "");
    if (!p) return;
    let st = null;
    try { st = fs.statSync(p); } catch (e) { st = null; }
    if (st && st.isDirectory()) {
      const files = [];
      walk(p, 0, files, 1000);
      for (const f of files) addFile(f);
      return;
    }
    if (st && st.isFile()) {
      const ext = path.extname(p).toLowerCase();
      if (ext === ".m3u" || ext === ".m3u8") { expandM3u(p); return; }
      if (AUDIO_EXT.has(ext)) addFile(p);
      return;
    }
    if (/^file:\/\//i.test(p)) addFile(p);
  };
  for (const raw of (paths || [])) {
    try { addPath(raw); } catch (e) {}
  }
  return { ok: true, tracks: out };
};

module.exports.parseM3u = function parseM3u(text) {
  const paths = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    paths.push(s);
  }
  return paths;
};
