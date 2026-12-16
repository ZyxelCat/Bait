// jokes.js — база анекдотов для Байта.
// Берём свежие анекдоты с сайтов анекдотов (anekdot.ru, anekdotov.net),
// складываем в data\jokes.json и выдаём по одному без повторов.
// Когда база кончается — круг начинается заново, а свежие докладываются сами.
const fs = require("fs");
const path = require("path");
const https = require("https");
const { config } = require("../config");

const DATA_DIR = path.join(config.root, "data");
const POOL_FILE = path.join(DATA_DIR, "jokes.json");
const SEED_FILE = path.join(__dirname, "..", "data", "jokes-seed.json");

const MIN_LEN = 45;
const MAX_LEN = 700;
const MAX_POOL = 900; // больше держать смысла нет

// ---------- сеть ----------
function getUrl(url, timeoutMs = 20000, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Bait/1.0",
          "accept-language": "ru,en;q=0.8",
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return resolve(getUrl(next, timeoutMs, redirects - 1));
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          const ct = String(res.headers["content-type"] || "");
          let text;
          if (/1251/i.test(ct)) {
            try {
              text = new TextDecoder("windows-1251").decode(buf);
            } catch {
              text = buf.toString("latin1");
            }
          } else {
            text = buf.toString("utf8");
          }
          resolve({ status: res.statusCode, text });
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error("таймаут")));
  });
}

// ---------- чистка html ----------
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&laquo;/g, "«")
    .replace(/&raquo;/g, "»")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;/g, "…")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)));
}

function clean(s) {
  return decodeEntities(
    String(s || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li)>/gi, "\n")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- источники ----------
// anekdotov.net: каждый анекдот в <div class=anekdot>
function parseAnekdotovNet(html) {
  const parts = String(html || "").split(/<div class=["']?anekdot["']?>/i).slice(1);
  const out = [];
  for (const p of parts) {
    let t = clean(p.split(/<div class=["']?anekdot["']?>/i)[0]);
    // хвосты: голосовалка и подпись «Рассказал(а)»
    t = t
      .replace(/\s*-\d\s*-\d\s*0\s*\+1\s*\+2[\s\S]*$/i, "")
      .replace(/\s*Рассказал\(а\)[\s\S]*$/i, "")
      .trim();
    if (t) out.push(t);
  }
  return out;
}

// anekdot.ru: RSS «свежая десятка»
function parseAnekdotRuRss(xml) {
  const out = [];
  const items = String(xml || "").match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const it of items) {
    const desc = (it.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i) || [])[1] || "";
    if (!desc) continue;
    const t = clean(desc.replace(/\[indent\]/gi, "\n"));
    if (t) out.push(t);
  }
  return out;
}

function arcLinks(html) {
  const re = /href=["']([^"']*\/anekdot\/arc\/\d{6}\.html)["']/gi;
  const set = new Set();
  let m;
  while ((m = re.exec(String(html || "")))) {
    const u = m[1].startsWith("http") ? m[1] : "https://anekdotov.net" + m[1];
    set.add(u);
  }
  return [...set];
}

// ---------- отбор «нормальных» анекдотов ----------
const BAD_RE =
  /(https?:\/\/|www\.|подпис|реклам|коммент|голосован|оцен|читать далее|смотрите также|источник|©|18\+|рассказал\(а\)|перейти на сайт|купить|скидк)/i;
const BAD_START_RE = /^(предупреждение|анекдоты здесь|стали в интернете появляться|реклама|подписывайтесь)/i;
// грубый мат не берём: Байт читает анекдоты вслух
const RUDE_RE = /(ху[йяе]|пизд|бля[дт]|еб[аё]|ебал|ебет|траха|мудак|залуп|дроч)/i;

function letters(s) {
  return s.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
}

function looksLikeJoke(text) {
  const t = String(text || "").trim();
  if (t.length < MIN_LEN || t.length > MAX_LEN) return false;
  if (BAD_RE.test(t) || BAD_START_RE.test(t) || RUDE_RE.test(t)) return false;
  if (/\* \* \*/.test(t)) return false;
  const L = letters(t);
  if (L.length < 30) return false;
  const cyr = (t.match(/[А-Яа-яЁё]/g) || []).length;
  if (cyr / L.length < 0.6) return false;
  // обрубки: почти нет слов
  const words = t.split(/\s+/).filter((w) => w.length > 1);
  if (words.length < 5) return false;
  return true;
}

function norm(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/g, " ")
    .trim();
}

// ---------- база ----------
function readJson(file, def) {
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const j = JSON.parse(raw);
    return j && typeof j === "object" ? j : def;
  } catch {
    return def;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 1), "utf8");
}

function seedJokes() {
  const j = readJson(SEED_FILE, { jokes: [] });
  return Array.isArray(j.jokes) ? j.jokes.map((x) => (typeof x === "string" ? x : x.t)).filter(Boolean) : [];
}

function loadPool() {
  let p = readJson(POOL_FILE, null);
  if (!p || !Array.isArray(p.jokes)) {
    p = { updated: "", jokes: seedJokes().map((t) => ({ t, src: "seed", d: "" })), used: [] };
    savePool(p);
  }
  if (!Array.isArray(p.used)) p.used = [];
  if (!p.jokes.length) {
    p.jokes = seedJokes().map((t) => ({ t, src: "seed", d: "" }));
    savePool(p);
  }
  return p;
}

function savePool(p) {
  writeJson(POOL_FILE, p);
}

function mergeJokes(pool, fresh, src, date) {
  const have = new Set(pool.jokes.map((j) => norm(j.t)));
  let added = 0;
  for (const t of fresh) {
    const text = String(t || "").trim();
    if (!looksLikeJoke(text)) continue;
    const n = norm(text);
    if (!n || have.has(n)) continue;
    have.add(n);
    pool.jokes.push({ t: text, src, d: date || "" });
    added++;
  }
  if (pool.jokes.length > MAX_POOL) pool.jokes = pool.jokes.slice(-MAX_POOL);
  return added;
}

// ---------- выдача ----------
function nextJokes(count = 1, topic = "") {
  const n = Math.max(1, Math.min(5, Math.round(Number(count) || 1)));
  const pool = loadPool();
  let used = new Set(pool.used);
  let free = pool.jokes.filter((j) => !used.has(norm(j.t)));
  if (!free.length) {
    // круг закончился — начинаем заново
    pool.used = [];
    used = new Set();
    free = pool.jokes.slice();
  }
  // «анекдот про Штирлица» — сначала ищем по теме, потом любые
  const tw = norm(topic)
    .split(" ")
    .filter((w) => w.length > 2);
  if (tw.length) {
    const match = (j) => {
      const n = norm(j.t);
      // «штирлица» → ищем по основе «штирлиц»
      return tw.some((w) => n.includes(w.length > 5 ? w.slice(0, w.length - 2) : w));
    };
    const themedFree = free.filter(match);
    if (themedFree.length) {
      free = themedFree;
    } else {
      // по теме всё уже показано — берём из показанных, но именно по теме
      const themedAll = pool.jokes.filter(match);
      if (themedAll.length) {
        free = themedAll;
        const nn = new Set(themedAll.map((j) => norm(j.t)));
        pool.used = pool.used.filter((x) => !nn.has(x));
      }
    }
  }
  const picked = [];
  for (let i = 0; i < n && free.length; i++) {
    const k = Math.floor(Math.random() * free.length);
    picked.push(free[k].t);
    free.splice(k, 1);
  }
  for (const t of picked) pool.used.push(norm(t));
  // держим список использованных в разумных пределах
  if (pool.used.length > 4000) pool.used = pool.used.slice(-3000);
  savePool(pool);
  return picked.join("\n\n");
}

// ---------- сбор свежих ----------
// архив anekdotov.net: страницы вида /anekdot/arc/YYMMDD.html
function archiveDates(days) {
  const out = [];
  const now = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getTime() - i * 24 * 3600 * 1000);
    const yy = String(d.getFullYear()).slice(2);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    out.push("https://anekdotov.net/anekdot/arc/" + yy + mm + dd + ".html");
  }
  return out;
}

async function harvest({ maxPages = 12, days = 0, verbose = false } = {}) {
  const pool = loadPool();
  const today = new Date().toISOString().slice(0, 10);
  let added = 0;
  const log = (s) => {
    if (verbose) console.log(s);
  };

  // 1) anekdot.ru — свежая десятка (самая выверенная подборка)
  try {
    const r = await getUrl("https://www.anekdot.ru/rss/export_j.xml");
    const items = parseAnekdotRuRss(r.text);
    const a = mergeJokes(pool, items, "anekdot.ru", today);
    added += a;
    log("anekdot.ru RSS: " + items.length + " шт, новых " + a);
  } catch (e) {
    log("anekdot.ru RSS: ошибка " + e.message);
  }

  // 2) anekdotov.net — свежие и архив за последние дни
  let pages = [];
  try {
    const t = await getUrl("https://anekdotov.net/anekdot/today.html");
    const fresh = parseAnekdotovNet(t.text);
    const a = mergeJokes(pool, fresh, "anekdotov.net", today);
    added += a;
    log("anekdotov.net сегодня: " + fresh.length + " шт, новых " + a);
    pages = pages.concat(arcLinks(t.text));
  } catch (e) {
    log("anekdotov.net сегодня: ошибка " + e.message);
  }
  try {
    const t = await getUrl("https://anekdotov.net/anekdot/lastdays.html");
    const fresh = parseAnekdotovNet(t.text);
    const a = mergeJokes(pool, fresh, "anekdotov.net", today);
    added += a;
    log("anekdotov.net последние дни: " + fresh.length + " шт, новых " + a);
    pages = pages.concat(arcLinks(t.text));
  } catch (e) {
    log("anekdotov.net последние дни: ошибка " + e.message);
  }

  pages = [...new Set(pages)];
  if (days > 0) pages = [...new Set(pages.concat(archiveDates(days)))];
  pages = pages.sort().reverse().slice(0, Math.max(maxPages, days || 0));
  for (const u of pages) {
    try {
      const t = await getUrl(u);
      const fresh = parseAnekdotovNet(t.text);
      const d = (u.match(/(\d{2})(\d{2})(\d{2})\.html/) || []).slice(1);
      const date = d.length === 3 ? "20" + d[0] + "-" + d[1] + "-" + d[2] : "";
      const a = mergeJokes(pool, fresh, "anekdotov.net", date);
      added += a;
      log(u + ": " + fresh.length + " шт, новых " + a);
    } catch (e) {
      log(u + ": ошибка " + e.message);
    }
  }

  pool.updated = new Date().toISOString();
  savePool(pool);
  return { added, total: pool.jokes.length };
}

// докладываем свежие в фоне, не чаще раза в 12 часов и не мешая ответу
let refreshing = false;
function refreshIfStale() {
  if (refreshing) return;
  const pool = loadPool();
  const last = Date.parse(pool.updated || "") || 0;
  if (Date.now() - last < 12 * 3600 * 1000) return;
  refreshing = true;
  harvest({ maxPages: 6, days: 3 })
    .catch(() => {})
    .finally(() => {
      refreshing = false;
    });
}

module.exports = { nextJokes, harvest, loadPool, POOL_FILE, SEED_FILE, looksLikeJoke };

// ---------- запуск из консоли ----------
if (require.main === module) {
  const want = Number(process.argv[3] || 500);
  (async () => {
    let total = loadPool().jokes.length;
    for (let round = 0; round < 8 && total < want; round++) {
      const r = await harvest({ maxPages: 60, days: 45, verbose: true });
      total = r.total;
      console.log("итого в базе: " + total + " (добавлено " + r.added + ")");
      if (!r.added) break;
    }
    const pool = loadPool();
    writeJson(SEED_FILE, {
      updated: new Date().toISOString(),
      jokes: pool.jokes.map((j) => j.t),
    });
    console.log("готово: " + pool.jokes.length + " анекдотов, база " + POOL_FILE + ", посев " + SEED_FILE);
    console.log("пример: " + (pool.jokes[0] || {}).t);
  })().catch((e) => {
    console.error("ошибка: " + e.message);
    process.exit(1);
  });
}
