// alarms.js - будильники и напоминания Байта.
// Будильник: время + дни недели (без дня - каждый день).
// Напоминание: конкретная дата/время или «через N минут».
const fs = require("fs");
const path = require("path");

const DAY_NAMES = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
const DAY_NAMES_PL = ["воскресеньям", "понедельникам", "вторникам", "средам", "четвергам", "пятницам", "субботам"];
const MONTHS = ["январ", "феврал", "март", "апрел", "ма", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"];

function str(v) {
  return v == null ? "" : String(v).trim();
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function norm(text) {
  return str(text)
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[!?,;…«»"']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

// ---------- числа словами (голос диктует «тринадцать часов пятьдесят две») ----------
const NUM_UNITS = {
  ноль: 0, нуль: 0,
  один: 1, одна: 1, одну: 1, одно: 1,
  два: 2, две: 2, двух: 2,
  три: 3, трех: 3,
  четыре: 4, четырех: 4,
  пять: 5, пяти: 5,
  шесть: 6, шести: 6,
  семь: 7, семи: 7,
  восемь: 8, восьми: 8,
  девять: 9, девяти: 9,
  десять: 10, десяти: 10,
  одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14,
  пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
};

const NUM_TENS = {
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50,
};

function wordsToNumbers(t) {
  const parts = String(t || "").split(" ");
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const w = parts[i];
    const tens = NUM_TENS[w];
    if (tens !== undefined) {
      const next = NUM_UNITS[parts[i + 1]];
      if (next !== undefined && next >= 1 && next <= 9) {
        out.push(String(tens + next));
        i++;
      } else {
        out.push(String(tens));
      }
      continue;
    }
    const u = NUM_UNITS[w];
    if (u !== undefined) {
      out.push(String(u));
      continue;
    }
    out.push(w);
  }
  return out.join(" ");
}

// ---------- порядковые числительные (даты: «двадцать пятого декабря») ----------
const ORD = (() => {
  const end = ["ый", "ого", "ом", "ым", "ое", "ая", "ые", "ых", "ой"];
  const base = {
    перв: 1, четверт: 4, пят: 5, шест: 6, седьм: 7, восьм: 8, девят: 9, десят: 10,
    одиннадцат: 11, двенадцат: 12, тринадцат: 13, четырнадцат: 14, пятнадцат: 15,
    шестнадцат: 16, семнадцат: 17, восемнадцат: 18, девятнадцат: 19,
    двадцат: 20, тридцат: 30,
  };
  const out = {
    третий: 3, третьего: 3, третьем: 3, третьим: 3, третье: 3, третья: 3, третьи: 3, третьих: 3,
    второй: 2, второго: 2, втором: 2, вторым: 2, второе: 2, вторая: 2, вторые: 2, вторых: 2,
    шестой: 6, шестого: 6, шестом: 6, шестым: 6, шестое: 6, шестая: 6, шестые: 6, шестых: 6,
  };
  for (const stem of Object.keys(base)) {
    for (const e of end) out[stem + e] = base[stem];
  }
  return out;
})();

function ordinalToNumbers(t) {
  const parts = String(t || "").split(" ");
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const w = parts[i];
    const o = ORD[w];
    if (o !== undefined) {
      const tensWord = parts[i - 1];
      const tens = NUM_TENS[tensWord];
      if (tens !== undefined && o >= 1 && o <= 9 && out.length && out[out.length - 1] === tensWord) {
        out[out.length - 1] = String(tens + o);
      } else {
        out.push(String(o));
      }
      continue;
    }
    out.push(w);
  }
  return out.join(" ");
}

// ---------- разбор времени ----------
function parseTime(t) {
  let h = null;
  let m = 0;
  let part = "";
  let mm = t.match(/(?:^|\s)(\d{1,2})[:.](\d{2})(?=\s|$)/);
  if (mm) {
    h = +mm[1];
    m = +mm[2];
  }
  if (h === null) {
    // «7 часов 30 минут»
    mm = t.match(/(?:^|\s)(\d{1,2})\s*(?:час(?:а|ов)?\s*)?(?:и\s*)?(\d{1,2})\s*минут/);
    if (mm) {
      h = +mm[1];
      m = +mm[2];
    }
  }
  if (h === null) {
    // «13 часов 52»
    mm = t.match(/(?:^|\s)(\d{1,2})\s*час(?:а|ов)?\s*(?:и\s*)?(\d{1,2})(?=\s|$)/);
    if (mm) {
      h = +mm[1];
      m = +mm[2];
    }
  }
  if (h === null) {
    // «в 6 30» - два числа подряд (минуты двумя цифрами)
    mm = t.match(/(?:^|\s)(\d{1,2})\s+(\d{2})(?=\s|$)/);
    if (mm) {
      h = +mm[1];
      m = +mm[2];
    }
  }
  if (h === null) {
    // «7 утра», «8 вечера», «7 часов»
    mm = t.match(/(?:^|\s)(\d{1,2})\s*(утра|дня|вечера|ночи|час(?:а|ов)?)(?=\s|$)/);
    if (mm) {
      h = +mm[1];
      part = mm[2];
      m = 0;
    }
  }
  if (h === null) {
    // «в 7», «на 7», «к 7»
    mm = t.match(/(?:^|\s)(?:в|во|на|к)\s+(\d{1,2})(?=\s|$)/);
    if (mm) {
      h = +mm[1];
      m = 0;
    }
  }
  if (h === null || h > 23 || m > 59) return null;
  if (part) {
    if (/(вечера|дня)/.test(part) && h < 12) h += 12;
    if (/(утра|ночи)/.test(part) && h === 12) h = 0;
  }
  return { h, m };
}

// ---------- разбор даты ----------
function monthFrom(word) {
  for (let i = 0; i < MONTHS.length; i++) {
    if (word.startsWith(MONTHS[i])) return i;
  }
  return -1;
}

function parseDate(t, now) {
  if (/послезавтра/.test(t)) return addDays(now, 2);
  if (/завтра/.test(t)) return addDays(now, 1);
  if (/сегодня/.test(t)) return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let m = t.match(/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/);
  if (m) {
    const d = +m[1];
    const mo = +m[2] - 1;
    let y = m[3] ? +m[3] : now.getFullYear();
    if (y < 100) y += 2000;
    if (d < 1 || d > 31 || mo < 0 || mo > 11) return null;
    if (!m[3] && new Date(y, mo, d, 23, 59).getTime() < now.getTime()) y++;
    return new Date(y, mo, d);
  }
  m = t.match(/(\d{1,2})\s+(январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]*\s*(\d{4})?/);
  if (m) {
    const d = +m[1];
    const mo = monthFrom(m[2]);
    if (mo < 0 || d < 1 || d > 31) return null;
    let y = m[3] ? +m[3] : now.getFullYear();
    if (!m[3] && new Date(y, mo, d, 23, 59).getTime() < now.getTime()) y++;
    return new Date(y, mo, d);
  }
  return null;
}

// «через 20 минут», «через 2 часа»
function parseIn(t, now) {
  const m = t.match(/через\s+(\d{1,3})\s*(минут[а-я]*|мин|час[а-я]*|ч)(?=\s|$)/);
  if (!m) return null;
  const n = +m[1];
  const ms = /^час|^ч$/.test(m[2]) ? n * 3600000 : n * 60000;
  return new Date(now.getTime() + ms);
}

// ---------- дни недели ----------
const DAY_RE = [
  [/понедельник|(^|\s)пн(\s|$)/, 1],
  [/вторник|(^|\s)вт(\s|$)/, 2],
  [/сред[аыуе]|(^|\s)ср(\s|$)/, 3],
  [/четверг|(^|\s)чт(\s|$)/, 4],
  [/пятниц|(^|\s)пт(\s|$)/, 5],
  [/суббот|(^|\s)сб(\s|$)/, 6],
  [/воскресен|(^|\s)вс(\s|$)/, 0],
];

function parseDays(t) {
  if (/(каждый день|ежедневно|каждое утро|каждую ночь)/.test(t)) return [];
  if (/(по будням|рабочие дни|по рабочим)/.test(t)) return [1, 2, 3, 4, 5];
  if (/(по выходным|на выходных|выходные дни)/.test(t)) return [0, 6];
  const days = [];
  for (const [re, n] of DAY_RE) if (re.test(t) && !days.includes(n)) days.push(n);
  return days.length ? days : null;
}

// ---------- текст напоминания ----------
const LABEL_DROP = new Set([
  "напомни", "напомнить", "напоминание", "напоминания", "напоминание:", "мне", "пожалуйста",
  "поставь", "поставьте", "создай", "добавь", "сделай", "будильник", "будильника",
  "про", "в", "во", "на", "к", "до", "через", "сегодня", "завтра", "послезавтра", "раз",
  "утра", "дня", "вечера", "ночи", "час", "часа", "часов", "минут", "минуты", "минуту",
  "каждый", "день", "ежедневно", "по", "будням", "выходным", "выходных",
  "понедельник", "понедельникам", "вторник", "вторникам", "среду", "средам",
  "четверг", "четвергам", "пятницу", "пятницам", "субботу", "субботам", "воскресенье", "воскресеньям",
  "января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа",
  "сентября", "октября", "ноября", "декабря",
]);

function labelOf(t) {
  return t
    .replace(/\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?/g, " ")
    .replace(/(\d{1,2})[:.](\d{2})/g, " ")
    .replace(/(?:^|\s)(?:в|во|на|к)\s+\d{1,2}(?=\s|$)/g, " ")
    .replace(/\d{1,2}\s*(утра|дня|вечера|ночи|час(а|ов)?|минут(ы|у)?)/g, " ")
    .replace(/(^|\s)\d{1,2}\s+раз(?=\s|$)/g, " ")
    .replace(/(\d{1,2})\s+(январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]*\s*(\d{4})?/g, " ")
    .replace(/через\s+\d{1,3}\s*(минут[а-я]*|мин|час[а-я]*|ч)/g, " ")
    .replace(/[.:]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !LABEL_DROP.has(w))
    .join(" ")
    .trim();
}

// ---------- разбор команды ----------
function parseCommand(text) {
  const raw = str(text);
  // «двадцать пятого» -> 25 (порядковые), «тринадцать» -> 13 (количественные)
  const t = wordsToNumbers(ordinalToNumbers(norm(raw)));
  if (!t) return null;
  const isAlarm = /(будильник|разбуди|побудк|подъем)/.test(t);
  const isRemind = /(напомн|напомин)/.test(t);
  if (!isAlarm && !isRemind) return null;
  // «напомни проверить будильник» - это напоминание, а не будильник:
  // будильником считаем только явную просьбу (разбуди/поставь будильник/будильник на …)
  const alarmVerb = /(разбуди|побудк|подъем|поставь\s+будильник|заведи\s+будильник|создай\s+будильник|будильник\s+на)/.test(t);
  const wantAlarm = isAlarm && !(isRemind && !alarmVerb);

  // вопросы-инструкции не выполняем; «какие будильники?» - можно
  if (/(^|\s)(как|почему|зачем|можно ли|что такое|расскажи|объясни)(\s|$)/.test(t)) return null;

  // выключить звонящий будильник
  if (/(выключи|отключи|останови|стоп)\s+(будильник|звонок|сигнал)/.test(t)) return { action: "stop" };

  // удалить
  if (/(удали|убери|сотри|отмени)/.test(t)) {
    const all = /(все|всё)/.test(t);
    const kind = /будильник/.test(t) ? "alarm" : "reminder";
    if (all) return { action: "delete", kind, all: true };
    const time = parseTime(t);
    if (time) return { action: "delete", kind, time: pad2(time.h) + ":" + pad2(time.m) };
    // «убери будильник», «отмени последний будильник» - удаляем последний поставленный
    return { action: "delete", kind, last: true };
  }

  // список
  if (/(какие|список|покажи|мои|все)/.test(t) && /(будильник|напомин)/.test(t)) {
    if (!/(поставь|создай|добавь|разбуди|напомни)/.test(t)) return { action: "list" };
  }

  const now = new Date();

  if (wantAlarm) {
    const time = parseTime(t);
    if (!time) return { action: "need-time", kind: "alarm" };
    const days = parseDays(t);
    return {
      action: "set",
      kind: "alarm",
      time: pad2(time.h) + ":" + pad2(time.m),
      days: days || [],
      // без дня недели - один раз (на ближайшее время), повтор только если попросили
      recurring: days !== null,
    };
  }

  // напоминание
  const at = parseIn(t, now) || (() => {
    const time = parseTime(t);
    if (!time) return null;
    const date = parseDate(t, now);
    const base = date || new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), time.h, time.m, 0, 0);
    if (!date && d.getTime() <= now.getTime()) d = new Date(d.getTime() + 86400000);
    return d;
  })();
  if (!at) return { action: "need-time", kind: "reminder" };
  return { action: "set", kind: "reminder", at: at.getTime(), label: labelOf(t) };
}

// ---------- хранилище ----------
function create(opts) {
  const dataDir = (opts && opts.dataDir) || process.cwd();
  const file = path.join(dataDir, "alarms.json");

  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      return Array.isArray(j) ? j : [];
    } catch {
      return [];
    }
  }

  function save(list) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(list, null, 2), "utf8");
    } catch {}
  }

  function list() {
    return load();
  }

  // ближайшее наступление времени «HH:MM» (сегодня, иначе завтра)
  function nextAt(time, now) {
    const [h, m] = String(time || "").split(":").map(Number);
    let d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
    if (d.getTime() <= now.getTime()) d = new Date(d.getTime() + 86400000);
    return d.getTime();
  }

  function add(cmd, now) {
    const t = now || new Date();
    const item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      kind: cmd.kind,
      createdAt: t.toISOString(),
    };
    if (cmd.kind === "alarm") {
      item.time = cmd.time;
      if (cmd.recurring) {
        item.days = Array.isArray(cmd.days) ? cmd.days : [];
        item.lastKey = "";
      } else {
        // одноразовый: сработает в ближайшее время и удалится
        item.days = [];
        item.at = nextAt(cmd.time, t);
        item.once = true;
      }
    } else {
      item.at = cmd.at;
      item.label = cmd.label || "";
      item.fired = false;
    }
    const db = load();
    db.push(item);
    save(db);
    return item;
  }

  function remove(kind, all, time, last) {
    const db = load();
    const removed = [];
    const keep = (a) => {
      if (a.kind === kind && (all || (time && a.time === time))) {
        removed.push(a);
        return false;
      }
      return true;
    };
    let rest = db.filter(keep);
    if (!all && !time && last) {
      // последний поставленный
      let idx = -1;
      let best = "";
      rest.forEach((a, i) => {
        if (a.kind !== kind) return;
        const key = String(a.createdAt || "");
        if (!best || key >= best) {
          best = key;
          idx = i;
        }
      });
      if (idx >= 0) removed.push(rest.splice(idx, 1)[0]);
    }
    if (removed.length) save(rest);
    return removed;
  }

  // какие будильники/напоминания пора показать
  function tick(now) {
    const db = load();
    const fired = [];
    let changed = false;
    for (let i = db.length - 1; i >= 0; i--) {
      const a = db[i];
      if (a.kind === "reminder") {
        if (!a.fired && a.at && now.getTime() >= a.at) {
          fired.push({ ...a });
          db.splice(i, 1);
          changed = true;
        }
        continue;
      }
      if (a.kind === "alarm") {
        // одноразовый будильник: наступило время - звеним и удаляем
        if (a.at) {
          if (now.getTime() >= a.at) {
            fired.push({ ...a, once: true });
            db.splice(i, 1);
            changed = true;
          }
          continue;
        }
        const [h, m] = String(a.time || "").split(":").map(Number);
        if (now.getHours() !== h || now.getMinutes() !== m) continue;
        if (a.days && a.days.length && !a.days.includes(now.getDay())) continue;
        const key = now.toDateString();
        if (a.lastKey === key) continue;
        a.lastKey = key;
        fired.push({ ...a });
        changed = true;
      }
    }
    if (changed) save(db);
    return fired;
  }

  return { list, add, remove, tick, file };
}

// ---------- человеческие описания ----------
function timeText(time) {
  const [h, m] = String(time).split(":").map(Number);
  return h + ":" + pad2(m);
}

function daysText(days) {
  if (!days || !days.length) return "каждый день";
  if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return "по будням";
  if (days.length === 2 && days.includes(0) && days.includes(6)) return "по выходным";
  return "по " + days.map((d) => DAY_NAMES_PL[d]).join(", ");
}

function dateText(ts) {
  const d = new Date(ts);
  return d.getDate() + "." + pad2(d.getMonth() + 1) + "." + d.getFullYear() + " в " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

// «сегодня в 14:03», «завтра в 7:00», иначе дата
function whenText(ts, now) {
  const d = new Date(ts);
  const n = now || new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 86400000);
  const hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  if (diff === 0) return "сегодня в " + hm;
  if (diff === 1) return "завтра в " + hm;
  if (diff === -1) return "вчера в " + hm;
  return dateText(ts);
}

function describe(a) {
  if (!a) return "";
  if (a.kind === "alarm") {
    if (a.at) return whenText(a.at) + " (один раз)";
    return timeText(a.time) + " - " + daysText(a.days);
  }
  return dateText(a.at) + (a.label ? " - " + a.label : "");
}

module.exports = {
  create,
  parseCommand,
  describe,
  timeText,
  daysText,
  dateText,
  whenText,
  DAY_NAMES,
};

function parseTimeA(t) {
  if (!t) return null;
  const s = String(t).toLowerCase().replace(/ё/g, "е").replace(/[!?.,;:…«»"']+/g, " ");
  if (/полдень|в полдень/.test(s)) return { h: 12, m: 0 };
  if (/полночь|в полночь/.test(s)) return { h: 0, m: 0 };
  let m = s.match(/(\d{1,2})\s*[:.]\s*(\d{1,2})/);
  if (m) return { h: pmodA(m[1]), m: Math.min(59, Number(m[2])) };
  let hh = null, mm = 0;
  const hm = s.match(/(\d{1,2})\s*(часов|час|ч|утра|дня|вечера|ночи)/);
  if (hm) hh = Number(hm[1]);
  const mmM = s.match(/(\d{1,2})\s*(минут|мин|минуту|минуты)/);
  if (mmM) mm = Math.min(59, Number(mmM[1]));
  if (hh == null) { const d = s.match(/(?:^|\s)(\d{1,2})(?:\s|$)/); if (d) hh = Number(d[1]); }
  if (hh == null) return null;
  if (/вечер/.test(s) && hh <= 11) hh += 12;
  if (/утр/.test(s) && hh > 12) hh -= 12;
  return { h: pmodA(hh), m: mm };
}
function pmodA(n) { return Math.max(0, Math.min(23, Number(n) || 0)); }
function parseInA(t, now) {
  const s = String(t || "").toLowerCase().replace(/ё/g, "е");
  if (!/через/.test(s)) return null;
  const base = new Date((now || new Date()).getTime());
  let sec = 0;
  const reH = new RegExp("(\\\\d+)[\\\\s]*(час|ч|часа|часов)", "g");
  const reM = new RegExp("(\\\\d+)[\\\\s]*(минут|мин|минуту|минуты)", "g");
  for (const m of s.matchAll(reH)) sec += Number(m[1]) * 3600;
  for (const m of s.matchAll(reM)) sec += Number(m[1]) * 60;
  if (sec === 0) {
    const byHour = s.match(/через[\\s]+(один|два|три|четыре|пять|шесть|семь|восемь|девять|десять|пятнадцать|двадцать|тридцать|сорок|пятьдесят|полтора)[\\s]+(час|часа|часов)/);
    if (byHour) { const w = ["один","два","три","четыре","пять","шесть","семь","восемь","девять","десять","пятнадцать","двадцать","тридцать","сорок","пятьдесят","полтора"].indexOf(byHour[1]); const vals = [1,2,3,4,5,6,7,8,9,10,15,20,30,40,50,1.5]; sec = Math.round((vals[w] >= 0 ? vals[w] : 1) * 3600); }
    const byMin = s.match(/через[\\s]+(один|два|три|четыре|пять|шесть|семь|восемь|девять|десять|пятнадцать|двадцать|тридцать|сорок|пятьдесят)[\\s]+(минут|мин)/);
    if (byMin && sec === 0) { const w = ["один","два","три","четыре","пять","шесть","семь","восемь","девять","десять","пятнадцать","двадцать","тридцать","сорок","пятьдесят"].indexOf(byMin[1]); const vals = [1,2,3,4,5,6,7,8,9,10,15,20,30,40,50]; if (w >= 0) sec = vals[w] * 60; }
    if (sec === 0 && /через[\\s]+час/.test(s)) sec = 3600;
    if (sec === 0) return null;
  }
  return new Date(base.getTime() + sec * 1000);
}
function parseDaysA(t) {
  const s = String(t || "").toLowerCase();
  if (/(каждый|кажд|ежедневн|все дни|любой день)/.test(s) && /день|дн/.test(s)) return [0,1,2,3,4,5,6];
  if (/по будн|в будни|будние|рабочие/.test(s)) return [1,2,3,4,5];
  if (/по выходн|в выходные|выходные/.test(s)) return [0,6];
  const map = { понедельник: 1, вторник: 2, среда: 3, четверг: 4, пятница: 5, суббота: 6, воскресенье: 0 };
  for (const k of Object.keys(map)) if (new RegExp("\\\\b" + k).test(s)) return [map[k]];
  return null;
}
function parseDateGlueA(t, now) {
  const pd = (typeof parseDate === "function") ? parseDate(t, now) : null;
  if (!pd) return null;
  return new Date(pd.getFullYear(), pd.getMonth(), pd.getDate(), 0, 0, 0, 0);
}
function parseCommandA(text) {
  const raw = String(text || "");
  let t = raw.toLowerCase().replace(/ё/g, "е").replace(/[!?.,;:…«»"']+/g, " ").replace(/\s+/g, " ").trim();
  if (typeof wordsToNumbers === "function") t = wordsToNumbers(t);
  if (typeof ordinalToNumbers === "function") t = ordinalToNumbers(t);
  t = t.replace(/\bstop\b/g, "стоп").replace(/\bnext\b/g, "дальше").replace(/\bback\b/g, "назад").replace(/\bprevious\b/g, "предыдущая").replace(/\blouder\b/g, "громче").replace(/\bquieter\b/g, "тише").replace(/\bvolume up\b/g, "громче").replace(/\bvolume down\b/g, "тише").replace(/\bplay radio\b/g, "включи радио").replace(/\bradio\b/g, "радио").replace(/\bplay\b/g, "включи").replace(/\bmusic\b/g, "музыка").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (/^(стоп|стоп радио|выключи|выключи радио|останови|останови радио|хватит|прекрати)$/.test(t)) return { action: "stop" };
  if (/(выключи|отключи|останови|стоп)\s+(будильник|звонок|сигнал)/.test(t)) return { action: "stop" };
  if (/(удали|убери|сотри|отмени)/.test(t)) { const all = /(все|всё)/.test(t); const kind = /будильник/.test(t) ? "alarm" : "reminder"; if (all) return { action: "delete", kind, all: true }; const time = (typeof parseTimeA === "function" ? parseTimeA(t) : null); if (time) return { action: "delete", kind, time: pad2(time.h) + ":" + pad2(time.m) }; return { action: "delete", kind, last: true }; }
  if (/(какие|список|покажи|мои|все)/.test(t) && /(будильник|напомин)/.test(t) && !/(поставь|создай|добавь|разбуди|напомни)/.test(t)) return { action: "list" };
  if (/(^|\s)(как|почему|зачем|можно ли|что такое|расскажи|объясни)(\s|$)/.test(t)) return null;
  const isAlarm = /(будильник|разбуди|побудк|подъем)/.test(t) || /(заведи|создай|поставь)\s+будильник/.test(t) || /разбуди/.test(t);
  const isRemind = /(напомн|напомин)/.test(t);
  const alarmVerb = /(разбуди|побудк|подъем|поставь\s+будильник|заведи\s+будильник|создай\s+будильник|будильник\s+на)/.test(t);
  const wantAlarm = isAlarm && !(isRemind && !alarmVerb);
  const now = new Date();
  const hasIn = (typeof parseInA === "function" && parseInA(t, now));
  const hasTime = (typeof parseTimeA === "function" && parseTimeA(t)) || hasIn || (typeof parseDaysA === "function" && parseDaysA(t) !== null) || (typeof parseDate === "function" && parseDate(t, now));
  if (wantAlarm) { const time = (typeof parseTimeA === "function" ? parseTimeA(t) : null); if (!time && !hasTime) return { action: "need-time", kind: "alarm" }; if (!time) return { action: "need-time", kind: "alarm" }; const days = (typeof parseDaysA === "function" ? parseDaysA(t) : null); return { action: "set", kind: "alarm", time: pad2(time.h) + ":" + pad2(time.m), days: (days || []), recurring: days !== null }; }
  const at = hasIn || (function () { const time = (typeof parseTimeA === "function" ? parseTimeA(t) : null); if (!time) return null; const date = (typeof parseDate === "function" ? parseDate(t, now) : null); const base = date || new Date(now.getFullYear(), now.getMonth(), now.getDate()); const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), time.h, time.m, 0, 0); if (!date && d.getTime() <= now.getTime()) d.setTime(d.getTime() + 86400000); return d; })();
  if (!at) { const gd = (typeof parseDateGlueA === "function" ? parseDateGlueA(t, now) : null); if (gd) at = gd; if (!at && hasTime) { const time2 = (typeof parseTimeA === "function" ? parseTimeA(t) : null); if (time2) { const b = new Date(now.getFullYear(), now.getMonth(), now.getDate(), time2.h, time2.m, 0, 0); if (b.getTime() <= now.getTime()) b.setTime(b.getTime() + 86400000); at = b; } } }
  if (!at) return { action: "need-time", kind: "reminder" };
  return { action: "set", kind: "reminder", at: at.getTime(), label: (typeof labelOf === "function" ? labelOf(t) : String(t).slice(0, 40)) };
}
module.exports = Object.assign({}, module.exports, { parseCommand: parseCommandA, parseTime: parseTimeA, parseIn: parseInA, parseDays: parseDaysA, parseDateGlue: parseDateGlueA });

function parseInA(t, now) {
  const s = String(t || "").toLowerCase().replace(/ё/g, "е");
  if (s.indexOf("через") < 0) return null;
  const base = new Date((now || new Date()).getTime());
  let sec = 0;
  const h = s.match(/через\s+(\d+)\s*(?:час|ч|часа|часов)/);
  const m = s.match(/через\s+(\d+)\s*(?:минут|мин|минуту|минуты)/);
  if (h) sec += Number(h[1]) * 3600;
  if (m) sec += Number(m[1]) * 60;
  if (sec === 0) {
    if (/через\s+полтора\s+час/.test(s)) sec = 5400;
    else if (/через\s+(\d+)\s+час/.test(s)) sec = Number(RegExp.$1) * 3600 || 3600;
    else if (/через\s+час/.test(s)) sec = 3600;
  }
  if (sec === 0) return null;
  return new Date(base.getTime() + sec * 1000);
}

