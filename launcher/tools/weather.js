// weather.js - погода для Байта: город запоминается, второй раз спрашивать не нужно.
// Данные: Open-Meteo (бесплатно, без ключей). Фаза луны считается по дате.
const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const http = require("http");

function fetchText(url, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, { timeout: timeoutMs, headers: { "User-Agent": "Bait/0.1" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchText(new URL(res.headers.location, url).toString(), timeoutMs));
      }
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(data));
    });
    req.on("timeout", () => req.destroy(new Error("таймаут сети")));
    req.on("error", reject);
  });
}

function fetchJson(url, timeoutMs) {
  return fetchText(url, timeoutMs).then((t) => JSON.parse(t));
}

// ---------- состояние: последний город и ожидание ответа ----------
function stateFile(ctx) {
  const dir = (ctx && ctx.dataRoot) || path.join(os.homedir(), ".config", "opencode");
  return path.join(dir, "weather.json");
}

function readState(ctx) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(ctx), "utf8")) || {};
  } catch {
    return {};
  }
}

function writeState(ctx, patch) {
  const st = { ...readState(ctx), ...patch };
  try {
    fs.mkdirSync(path.dirname(stateFile(ctx)), { recursive: true });
    fs.writeFileSync(stateFile(ctx), JSON.stringify(st, null, 1), "utf8");
  } catch {}
  return st;
}

// ---------- названия городов ----------
// частые разговорные названия, которые геокодер понимает неправильно
const CITY_ALIASES = {
  питер: "Санкт-Петербург",
  спб: "Санкт-Петербург",
  петербург: "Санкт-Петербург",
  "санкт петербург": "Санкт-Петербург",
  "санкт-петербург": "Санкт-Петербург",
  мск: "Москва",
  москва: "Москва",
  екб: "Екатеринбург",
  нижний: "Нижний Новгород",
  "нижний новгород": "Нижний Новгород",
  ростов: "Ростов-на-Дону",
  "ростов-на-дону": "Ростов-на-Дону",
  "нальчик": "Нальчик",
};

function normalizeCity(name) {
  const s = String(name || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[?!.,:;()«»"'`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  if (CITY_ALIASES[s]) return CITY_ALIASES[s];
  // падеж: «питере» -> «питер», «москве» -> алиаса нет, дальше геокодер
  const m = s.match(/^(.*?)(ами|ями|ах|ях|ой|ей|ом|ем|е|и|у|ю|ы|а|я)$/);
  if (m && m[1].length >= 3 && CITY_ALIASES[m[1]]) return CITY_ALIASES[m[1]];
  return s;
}

// «Казани» -> «Казань», «Москве» -> «Москва», «Лондоне» -> «Лондон»
function cityVariants(name) {
  const base = normalizeCity(name);
  const out = [];
  const push = (v) => {
    const s = String(v || "").trim();
    if (s && !out.includes(s)) out.push(s);
  };
  push(base);
  const m = base.match(/^(.*?)(ами|ями|ах|ях|ой|ей|ом|ем|е|и|у|ю|ы|а|я)$/);
  if (m && m[1].length >= 3) {
    const stem = m[1];
    for (const suf of ["", "а", "я", "ь", "ы"]) push(stem + suf);
  }
  return out;
}

async function geocodeCity(name, ctx) {
  const st = readState(ctx);
  const cache = st.cities || {};
  const key = normalizeCity(name);
  if (cache[key] && Date.now() - (cache[key].at || 0) < 60 * 24 * 3600 * 1000) return cache[key];

  // Перебираем ВСЕ варианты названия и собираем кандидатов: у геокодера «Казани»
  // может найтись только турецкий «Казан», а «Казан» - уже Казань в России.
  const variants = cityVariants(name);
  const candidates = [];
  for (const variant of variants) {
    const url =
      "https://geocoding-api.open-meteo.com/v1/search?name=" +
      encodeURIComponent(variant) +
      "&count=5&language=ru&format=json";
    let j;
    try {
      j = await fetchJson(url, 15000);
    } catch {
      continue;
    }
    const list = Array.isArray(j && j.results) ? j.results : [];
    for (const r of list) {
      const rn = String(r.name || "").toLowerCase();
      const v = variant.toLowerCase();
      // имя должно быть похоже на запрос (иначе «Казанлык» вместо «Казань»)
      if (!rn.startsWith(v.slice(0, 4)) && !v.startsWith(rn.slice(0, 4))) continue;
      candidates.push({ r, exact: rn === v ? 2 : rn.startsWith(v) ? 1 : 0, variant });
    }
    if (candidates.some((c) => c.r.country_code === "RU")) break; // нашли российский город - хватит
  }
  if (!candidates.length) return null;

  const ru = candidates.filter((c) => c.r.country_code === "RU");
  const pool = ru.length ? ru : candidates;
  pool.sort((a, b) => {
    const ea = a.exact + (Number(a.r.population) || 0) / 1e9;
    const eb = b.exact + (Number(b.r.population) || 0) / 1e9;
    return eb - ea;
  });
  const best = pool[0].r;
  const found = {
    name: best.name || variants[0],
    country: best.country_code || "",
    admin: best.admin1 || "",
    lat: Number(best.latitude),
    lon: Number(best.longitude),
    at: Date.now(),
  };
  cache[key] = found;
  writeState(ctx, { cities: cache });
  return found;
}

// ---------- погодные коды WMO ----------
const WMO = {
  0: "ясно",
  1: "преимущественно ясно",
  2: "переменная облачность",
  3: "пасмурно",
  45: "туман",
  48: "изморозь и туман",
  51: "слабая морось",
  53: "морось",
  55: "сильная морось",
  56: "ледяная морось",
  57: "сильная ледяная морось",
  61: "слабый дождь",
  63: "дождь",
  65: "сильный дождь",
  66: "ледяной дождь",
  67: "сильный ледяной дождь",
  71: "слабый снег",
  73: "снег",
  75: "сильный снег",
  77: "снежная крупа",
  80: "слабый ливень",
  81: "ливень",
  82: "сильный ливень",
  85: "слабый снегопад",
  86: "сильный снегопад",
  95: "гроза",
  96: "гроза с градом",
  99: "сильная гроза с градом",
};

function describeWeather(code) {
  return WMO[Number(code)] || "без описания";
}

// ---------- фаза луны ----------
function moonPhase(date = new Date()) {
  const synodic = 29.530588853;
  const ref = Date.UTC(2000, 0, 6, 18, 14); // известное новолуние
  let age = ((date.getTime() - ref) / 86400000) % synodic;
  if (age < 0) age += synodic;
  const frac = age / synodic;
  const illum = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100);
  let name;
  if (frac < 0.034 || frac >= 0.966) name = "новолуние";
  else if (frac < 0.216) name = "растущий серп";
  else if (frac < 0.284) name = "первая четверть";
  else if (frac < 0.466) name = "растущая";
  else if (frac < 0.534) name = "полная";
  else if (frac < 0.716) name = "убывающая";
  else if (frac < 0.784) name = "последняя четверть";
  else name = "убывающий серп";
  return { name, illum: Math.max(0, Math.min(100, illum)), frac };
}

// ---------- время ----------
function hhmm(iso) {
  const m = String(iso || "").match(/T(\d{2}:\d{2})/);
  return m ? m[1] : "";
}

const RU_WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

function parseDays(text) {
  const t = String(text || "").toLowerCase().replace(/ё/g, "е");
  if (/(на\s+две\s+недел[июь]|две\s+недел[июь]|2\s+недел[июь]|14\s+дней|на\s+14\s+дн)/i.test(t)) return { days: 14, label: "на две недели" };
  if (/(на\s+недел[юяе]|7\s+дней|на\s+7\s+дн)/i.test(t)) return { days: 7, label: "на неделю" };
  if (/на\s+месяц|на\s+мес\b/i.test(t)) return { days: 16, label: "на месяц" };
  if (/(на\s+)?завтра|послезавтра/i.test(t)) return { days: 2, label: "на завтра" };
  if (/сегодня|сейчас/i.test(t)) return { days: 2, label: "сегодня" };
  return { days: 2, label: "сегодня" };
}

function nowIsoHour(offsetMinutes = 0) {
  const d = new Date(Date.now() + offsetMinutes * 60000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

// ---------- прогноз ----------
async function forecast(city, days) {
  const d = Math.max(1, Math.min(16, Number(days) >= 1 ? Number(days) : 3));
  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=" +
    city.lat +
    "&longitude=" +
    city.lon +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,pressure_msl" +
    "&hourly=precipitation,precipitation_probability,weather_code,temperature_2m" +
    "&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,weather_code,precipitation_sum,precipitation_probability_max" +
    "&wind_speed_unit=ms" +
    "&timezone=auto&forecast_days=" + d;
  return fetchJson(url, 25000);
}

// ближайший дождь/снег в пределах 12 часов: «с 18:00 до 21:00» или «не ожидается»
function precipitationWindow(hourly) {
  const times = (hourly && hourly.time) || [];
  const prec = (hourly && hourly.precipitation) || [];
  const prob = (hourly && hourly.precipitation_probability) || [];
  const codes = (hourly && hourly.weather_code) || [];
  if (!times.length) return "";
  const now = nowIsoHour();
  let start = times.findIndex((t) => t >= now);
  if (start < 0) start = 0;
  const end = Math.min(times.length, start + 12);
  let blockStart = -1;
  let blockEnd = -1;
  let blockCode = 0;
  let blockProb = 0;
  for (let i = start; i < end; i++) {
    const wet = Number(prec[i] || 0) > 0.05 || Number(prob[i] || 0) >= 50;
    if (wet) {
      if (blockStart < 0) blockStart = i;
      blockEnd = i;
      if (!blockCode || Number(prob[i] || 0) > blockProb) {
        blockCode = Number(codes[i] || blockCode);
        blockProb = Number(prob[i] || 0);
      }
    } else if (blockStart >= 0) {
      break; // берём только первый непрерывный отрезок
    }
  }
  if (blockStart < 0) return "в ближайшие 12 часов осадков не ожидается";
  const from = hhmm(times[blockStart]) || "";
  const toHour = new Date(new Date(times[blockEnd] + ":00").getTime() + 3600000);
  const to = `${String(toHour.getHours()).padStart(2, "0")}:00`;
  const kind = describeWeather(blockCode);
  const p = blockProb ? ` (вероятность ${blockProb}%)` : "";
  if (blockStart === start) return `${kind} - сейчас и до ${to}${p}`;
  return `${kind} - с ${from} до ${to}${p}`;
}

// «Москва» -> «Москве», «Казань» -> «Казани», «Нью-Йорк» -> «Нью-Йорке»
function inCity(name) {
  const n = String(name || "").trim();
  if (!n) return "";
  const parts = n.split("-");
  const last = parts.pop();
  const low = last.toLowerCase();
  let inf;
  if (/[ая]$/.test(low)) inf = last.slice(0, -1) + "е";
  else if (/[ьй]$/.test(low)) inf = last.slice(0, -1) + "и";
  else if (/[оеуыиэю]$/.test(low)) inf = last;
  else inf = last + "е";
  return parts.length ? parts.join("-") + "-" + inf : inf;
}

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

// температура словами: «минус 4 градуса», «ноль градусов», «12 градусов»
function tempWords(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return "нет данных";
  if (n === 0) return "ноль градусов";
  const word = plural(n, "градус", "градуса", "градусов");
  return n < 0 ? `минус ${Math.abs(n)} ${word}` : `${n} ${word}`;
}

// то же, но без слова «градус» - когда оно уже сказано в этой фразе
function tempShort(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return "нет данных";
  if (n === 0) return "ноль";
  return n < 0 ? `минус ${Math.abs(n)}` : String(n);
}

// ---------- магнитные бури (планетарный Kp-индекс, NOAA) ----------
const KP_URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json";

async function stormNow() {
  try {
    const rows = await fetchJson(KP_URL, 8000);
    if (!Array.isArray(rows) || rows.length < 2) return null;
    const obs = rows.filter((r) => r && String(r.observed) === "observed" && Number.isFinite(Number(r.kp)));
    if (!obs.length) return null;
    const kp = Number(obs[obs.length - 1].kp);
    return { kp, level: stormLevel(kp), about: stormAbout(kp) };
  } catch {
    return null;
  }
}

// Kp 0-9 -> сила по пятибалльной шкале
function stormLevel(kp) {
  if (kp >= 9) return 5;
  if (kp >= 8) return 4;
  if (kp >= 7) return 3;
  if (kp >= 6) return 2;
  if (kp >= 5) return 1;
  return 0;
}

function stormAbout(kp) {
  const lvl = stormLevel(kp);
  if (lvl === 0) return "спокойно";
  if (lvl === 1) return "слабая буря";
  if (lvl === 2) return "умеренная буря";
  if (lvl === 3) return "сильная буря";
  if (lvl === 4) return "очень сильная буря";
  return "экстремальная буря";
}

function stormLine(storm) {
  if (!storm) return "Магнитные бури: нет данных.";
  const kp = Math.round(storm.kp * 10) / 10;
  const level = Number.isFinite(storm.level) ? storm.level : stormLevel(storm.kp);
  const about = storm.about || stormAbout(storm.kp);
  return `Магнитные бури: ${level} из 5 - ${about} (Kp ${kp}).`;
}

// ---------- гололёд на дорогах ----------
// Говорим только в холодное время года (ноябрь-март) и только если мороз/около ноля.
// Летом и в тёплые дни строка не выводится вовсе.
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const ICE_CODES = new Set([66, 67]); // ледяной дождь

function iceLine(data) {
  const month = new Date().getMonth() + 1;
  const coldSeason = month >= 11 || month <= 3;
  if (!coldSeason) return "";

  const cur = (data && data.current) || {};
  const h = (data && data.hourly) || {};
  const times = h.time || [];
  const temps = h.temperature_2m || [];
  const prec = h.precipitation || [];
  const codes = h.weather_code || [];
  const tNow = Number(cur.temperature_2m);

  const nowIso = nowIsoHour();
  let start = times.findIndex((t) => t >= nowIso);
  if (start < 0) start = 0;
  const from = Math.max(0, start - 6);
  const to = Math.min(times.length, start + 12);

  let minT = Infinity;
  let wet = 0;
  let snow = false;
  let iceRain = false;
  for (let i = from; i < to; i++) {
    const tv = Number(temps[i]);
    if (Number.isFinite(tv)) minT = Math.min(minT, tv);
    const p = Number(prec[i]);
    if (Number.isFinite(p)) wet += p;
    const c = Number(codes[i]);
    if (SNOW_CODES.has(c)) snow = true;
    if (ICE_CODES.has(c)) iceRain = true;
  }
  if (!Number.isFinite(minT)) minT = tNow;
  if (!Number.isFinite(minT)) return "";
  if (minT > 1.5) return ""; // тепло - про гололёд ничего не говорим

  if (iceRain) return "⚠️ На дорогах гололёд: ледяной дождь.";
  if (snow && minT <= -0.5) return "⚠️ На дорогах гололедица и снежный накат.";
  if ((wet >= 0.2 || snow) && minT <= 1) return "⚠️ На дорогах возможен гололёд: около ноля и осадки.";
  const hum = Number(cur.relative_humidity_2m);
  if (Number.isFinite(tNow) && tNow <= 0 && Number.isFinite(hum) && hum >= 90) {
    return "⚠️ На дорогах возможна гололедица: сыро и морозно.";
  }
  return "На дорогах гололёда не ожидается.";
}

function formatAnswer(city, data, moon, storm) {
  const cur = (data && data.current) || {};
  const daily = (data && data.daily) || {};
  const t = Number(cur.temperature_2m);
  const feels = Number(cur.apparent_temperature);
  const hum = Number(cur.relative_humidity_2m);
  const code = Number(cur.weather_code);
  const lines = [];
  lines.push(`**Погода в ${inCity(city.name)}**`);
  lines.push(`Сейчас ${tempWords(t)}, ощущается как ${tempShort(feels)}, ${describeWeather(code)}.`);
  lines.push(`Влажность ${Math.round(hum)}%.`);
  const pressure = Number(cur.pressure_msl);
  if (Number.isFinite(pressure)) {
    const mm = Math.round(pressure * 0.750062); // гектопаскали -> мм ртутного столба
    const word = plural(mm, "миллиметр", "миллиметра", "миллиметров");
    const what = mm > 770 ? "повышенное" : mm < 750 ? "пониженное" : "в норме";
    lines.push(`Давление ${mm} ${word} ртутного столба - \u0003${what}.`);
  }
  const wind = Number(cur.wind_speed_10m);
  const gust = Number(cur.wind_gusts_10m);
  if (Number.isFinite(wind)) {
    const w = Math.round(wind);
    const unit = (n) => `${n} ${plural(n, "метр", "метра", "метров")} в секунду`;
    const g = Number.isFinite(gust) && gust > wind + 1
      ? `, порывы до ${Math.round(gust)} метров в секунду`
      : "";
    lines.push(`Ветер ${unit(w)}${g}.`);
  }
  lines.push(`Осадки: ${precipitationWindow(data && data.hourly)}.`);
  const ice = iceLine(data);
  if (ice) lines.push(ice);
  lines.push(stormLine(storm));
  lines.push(`Луна: ${moon.name}, ${moon.illum}%.`);
  const rise = hhmm((daily.sunrise || [])[0]);
  const set = hhmm((daily.sunset || [])[0]);
  if (rise && set) lines.push(`Рассвет в ${rise}, закат в ${set}.`);
  return lines.join("\n");
}

function weatherObject(city, data, moon, storm) {
  const cur = (data && data.current) || {};
  const daily = (data && data.daily) || {};
  const t = Number(cur.temperature_2m);
  const feels = Number(cur.apparent_temperature);
  const hum = Number(cur.relative_humidity_2m);
  const mmP = Number(cur.pressure_msl);
  const mmHg = Number.isFinite(mmP) ? Math.round(mmP * 0.750062) : null;
  const wind = Number(cur.wind_speed_10m);
  const gust = Number(cur.wind_gusts_10m);
  const code = Number(cur.weather_code);
  const nowP = Number(cur.precipitation);
  const pprob = Number(cur.precipitation_probability);
  const precipActive = (Number.isFinite(nowP) && nowP > 0.05) || (Number.isFinite(pprob) && pprob >= 50);
  const iceText = iceLine(data);
  // ближайшие 12 часов осадков — для мини-карты в виджете
  const h = (data && data.hourly) || {};
  const htimes = h.time || [];
  const hprec = h.precipitation || [];
  const hprob = h.precipitation_probability || [];
  const hcodes = h.weather_code || [];
  const hnow = nowIsoHour();
  let hstart = htimes.findIndex((t) => t >= hnow);
  if (hstart < 0) hstart = 0;
  const precipHours = [];
  for (let i = hstart; i < Math.min(htimes.length, hstart + 12); i++) {
    precipHours.push({
      hour: hhmm(htimes[i]),
      mm: Number.isFinite(Number(hprec[i])) ? Number(hprec[i]) : 0,
      prob: Number.isFinite(Number(hprob[i])) ? Math.round(Number(hprob[i])) : null,
      code: Number.isFinite(Number(hcodes[i])) ? Number(hcodes[i]) : null,
    });
  }
  const days = [];
  const times = daily.time || [];
  const tmins = daily.temperature_2m_min || [];
  const tmaxs = daily.temperature_2m_max || [];
  const codes = daily.weather_code || [];
  const psum = daily.precipitation_sum || [];
  const pprobD = daily.precipitation_probability_max || [];
  for (let i = 0; i < times.length; i++) {
    const iso = String(times[i] || "");
    days.push({
      date: iso.slice(0, 10),
      weekday: RU_WEEKDAYS[new Date(iso + "T00:00:00").getDay()] || "",
      code: Number(codes[i]),
      desc: describeWeather(Number(codes[i])),
      tmin: Number.isFinite(Number(tmins[i])) ? Math.round(Number(tmins[i])) : null,
      tmax: Number.isFinite(Number(tmaxs[i])) ? Math.round(Number(tmaxs[i])) : null,
      precip_mm: Number.isFinite(Number(psum[i])) ? Number(psum[i]) : null,
      precip_prob: Number.isFinite(Number(pprobD[i])) ? Math.round(Number(pprobD[i])) : null,
    });
  }
  const moonOut = moon || { name: "", illum: 0, frac: 0 };
  return {
    city: city && (city.name || city),
    current: {
      temp: Number.isFinite(t) ? t : null,
      feels: Number.isFinite(feels) ? feels : null,
      humidity: Number.isFinite(hum) ? Math.round(hum) : null,
      pressure_mm: mmHg,
      pressure_note: mmHg === null ? "" : mmHg > 770 ? "повышенное" : mmHg < 750 ? "пониженное" : "в норме",
      wind_ms: Number.isFinite(wind) ? Math.round(wind) : null,
      gusts_ms: Number.isFinite(gust) ? Math.round(gust) : null,
      code: Number.isFinite(code) ? code : null,
      desc: describeWeather(code),
    },
    precip: { text: precipitationWindow(data && data.hourly), prob: Number.isFinite(pprob) ? Math.round(pprob) : null, active: !!precipActive },
    precipHours,
    ice: { flag: iceText !== "", text: iceText },
    storm: storm
      ? { kp: Math.round(storm.kp * 10) / 10, level: Number.isFinite(storm.level) ? storm.level : stormLevel(storm.kp), text: stormLine(storm) }
      : { kp: null, level: null, text: stormLine(null) },
    moon: { name: moonOut.name, illum: moonOut.illum, frac: moonOut.frac, waxing: moonOut.frac < 0.5 },
    sunrise: hhmm((daily.sunrise || [])[0]),
    sunset: hhmm((daily.sunset || [])[0]),
    days,
  };
}

// ---------- главное ----------
async function run(args = {}, ctx) {
  const st = readState(ctx);
  const city = args && args.city;
  let name = normalizeCity(city) || normalizeCity(st.lastCity && st.lastCity.name);
  if (!name) return "не понял город - скажи, в каком городе нужна погода";

  const found = await geocodeCity(name, ctx);
  if (!found) {
    return `не нашёл город «${String(city || name).trim()}» - назови по-другому, например «Казань» или «Москва»`;
  }
  const text = (args && (args.query || args.text || args.ask)) || "";
  const pd = parseDays(text);
  const days = (args && args.days) || pd.days;
  // свежий ответ на тот же город и тот же срок отдаём сразу из кэша (5 минут):
  // даже если сеть медленная, повторный вопрос не ждём
  const cacheKey = [found.lat, found.lon, days, pd.label].join("|");
  const cached = st.cache;
  if (cached && cached.key === cacheKey && cached.answer && Date.now() - (cached.at || 0) < 5 * 60000) {
    return cached.answer;
  }
  let data;
  let storm;
  try {
    [data, storm] = await Promise.all([forecast(found, days), stormNow()]);
  } catch (e) {
    return `не удалось получить погоду для «${found.name}»: ${e.message || e}`;
  }
  const moon = moonPhase(new Date());
  const wo = weatherObject(found, data, moon, storm);
  let answer;
  if (days > 2 || pd.label === "на завтра") {
    const tomorrow = pd.label === "на завтра";
    // \u0001 после заголовка — пауза 1,2 с перед первой строкой прогноза при озвучке
    const head = `**Погода в ${inCity(found.name)} ${pd.label}` + (pd.label === "на месяц" ? " (максимум 16 дней)" : "") + "**\u0001";
    const lines = [head];
    const d = (data && data.daily) || {};
    const times = d.time || [];
    const tmins = d.temperature_2m_min || [];
    const tmaxs = d.temperature_2m_max || [];
    const codes = d.weather_code || [];
    const psum = d.precipitation_sum || [];
    const pprobD = d.precipitation_probability_max || [];
    const from = tomorrow ? 1 : 0;
    const to = tomorrow ? Math.min(2, times.length) : Math.min(days, times.length);
    for (let i = from; i < to; i++) {
      const iso = String(times[i] || "");
      const ddmm = `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
      const rel = i === 0 ? "Сегодня" : i === 1 ? "Завтра" : RU_WEEKDAYS[new Date(iso + "T00:00:00").getDay()] || "";
      const tmin = Number.isFinite(Number(tmins[i])) ? Math.round(Number(tmins[i])) : "?";
      const tmax = Number.isFinite(Number(tmaxs[i])) ? Math.round(Number(tmaxs[i])) : "?";
      const desc = describeWeather(Number(codes[i]));
      const mm = Number.isFinite(Number(psum[i])) ? Number(psum[i]) : "?";
      const pp = Number.isFinite(Number(pprobD[i])) ? Math.round(Number(pprobD[i])) : "?";
      lines.push(`${rel}, ${ddmm}: ${tmin}...${tmax}°, ${desc}, осадки ${mm} мм (${pp}%).`);
    }
    answer = lines.join("\n");
  } else {
    answer = formatAnswer(found, data, moon, storm);
  }
  const outAnswer = answer + "\n@@WEATHER@@" + JSON.stringify(wo) + "@@";
  writeState(ctx, {
    lastCity: { name: found.name, country: found.country, lat: found.lat, lon: found.lon, at: Date.now() },
    askedAt: Date.now(),
    cache: { key: cacheKey, at: Date.now(), answer: outAnswer },
  });
  return outAnswer;
}

function lastCity(ctx) {
  const st = readState(ctx);
  return (st.lastCity && st.lastCity.name) || "";
}

function askCity(ctx) {
  writeState(ctx, { askedAt: Date.now() });
  return "В каком городе нужна погода?";
}

function awaitingCity(ctx) {
  const st = readState(ctx);
  return !!(st.askedAt && Date.now() - st.askedAt < 15 * 60000);
}

// ---------- разбор фразы ----------
const WEATHER_WORDS = /(погод|прогноз|дожд|снег|температур|градус|влажност|рассвет|закат|на\s+улице|за\s+окном|холодно|тепло)/i;
// вопросы про готовку («запекать при какой температуре?») - это не погода,
// хотя в них есть «температура», «градусы», «тепло» и т.п.
const COOK_ASK = /(духовк|запек|запека|готов|свар|варить|жар|фриктюр|фритюр|микроволнов|рецепт|блюд|тесто|котлет|мясо|куриц|картош|овощ|рыб|пирог|торт|каш|суп|борщ|маринад|ужин|обед|завтрак|сковород|кастрюл|мультиварк|аэрогрил|грил|жарк|зажар)/i;

function isWeatherQuestion(text) {
  const t = String(text || "").toLowerCase();
  if (!t.trim()) return false;
  if (COOK_ASK.test(t) && !/(погод|прогноз|на\s+улице|за\s+окном)/.test(t)) return false;
  if (/(как\s+погода|погода\s+в|погода\s+на|прогноз\s+погод)/.test(t)) return true;
  return WEATHER_WORDS.test(t) && !/(новост|курс|цена|анекдот|радио)/.test(t);
}

const CITY_STOP = new Set([
  "какая", "какой", "какое", "какие", "погода", "погоду", "погоде", "погодка", "погоды", "прогноз",
  "сегодня", "завтра", "послезавтра", "неделю", "недели", "две", "месяц", "дней", "прогноз", "7", "14", "16", "2",
  "сейчас", "скажи", "покажи", "узнай", "мне", "пожалуйста", "будет", "есть",
  "что", "как", "там", "ли", "на", "по", "с", "со", "у", "город", "городе", "в", "во", "и", "а",
  "температура", "влажность", "дождь", "снег", "градусов", "сколько", "какая-то", "хочу", "узнать",
  "улице", "улица", "окном", "окно", "за", "холодно", "тепло", "насколько",
]);

function cityFromText(text) {
  let t = String(text || "").toLowerCase();
  t = t.replace(/[?!.,:;()«»"'`]+/g, " ");
  const words = t.split(/\s+/).filter(Boolean);
  const kept = [];
  for (const w of words) {
    if (CITY_STOP.has(w)) continue;
    if (/^(в|во|на)$/.test(w)) continue;
    kept.push(w);
  }
  // убираем «в» внутри фразы («погода в казани» уже отсеяно стоп-словами)
  const city = kept.join(" ").trim();
  if (!city) return "";
  if (city.length > 40) return "";
  if (city.split(/\s+/).length > 3) return "";
  return city;
}

function isCityAnswer(text) {
  const t = String(text || "").trim();
  if (!t || t.length > 40) return false;
  if (/\d/.test(t)) return false;
  if (isWeatherQuestion(t)) return false;
  if (/(новост|курс|цена|анекдот|радио|время|дата|переведи|открой|создай|напомни)/i.test(t)) return false;
  const words = t.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 3;
}

module.exports = { fetchJson, geocodeCity, run, lastCity, askCity, awaitingCity, isWeatherQuestion, cityFromText, isCityAnswer, moonPhase, stormNow, stormLevel, stormLine, formatAnswer, iceLine, parseDays, weatherObject };
