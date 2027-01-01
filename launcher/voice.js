// voice.js — голос Байта: распознавание речи (Vosk, свой сервис) и озвучка (Windows SAPI)
//
// Vosk-модель (~2.5 ГБ) грузится около минуты, поэтому держим ОДИН процесс
// bait-stt.py --serve: он загружает модель при старте приложения, а кнопка
// «Голос» только просит его послушать.
const { spawn, execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const stress = require("./stress");

const SPEAK_SCRIPT = path.join(__dirname, "voice", "speak.ps1");
const VOICES_SCRIPT = path.join(__dirname, "voice", "voices.ps1");
const PLAY_SCRIPT = path.join(__dirname, "voice", "play.ps1");
const SILERO_SCRIPT = path.join(__dirname, "voice", "silero_speak.py");
const STT_SCRIPT = path.join(__dirname, "voice", "bait-stt.py");

// На «чистой» машине PATH может быть урезан, и spawn("powershell") падает с ENOENT.
// Поэтому берём системные программы по полному пути.
const SYSTEM_ROOT = process.env.SystemRoot || "C:\\Windows";
const SYS32 = path.join(SYSTEM_ROOT, "System32");

function sysExe(rel, fallback) {
  const full = path.join(SYS32, rel);
  return fs.existsSync(full) ? full : fallback;
}

const PS_EXE = sysExe(path.join("WindowsPowerShell", "v1.0", "powershell.exe"), "powershell");
const TASKKILL = sysExe("taskkill.exe", "taskkill");

function pythonArgs(cfg, script, extra) {
  // "py" — лаунчер Windows: ему нужен -3; python.exe такого флага не понимает.
  // -B: не писать __pycache__ рядом с программой (иначе остаётся после удаления).
  const base = /(^|[\\/])py(\.exe)?$/i.test(cfg.pythonExe) ? ["-3", "-B", "-X", "utf8"] : ["-B", "-X", "utf8"];
  return [...base, script, ...extra];
}

// ---------- сервис распознавания ----------
const stt = {
  proc: null,
  ready: false,
  starting: null,
  pending: null, // { resolve, onEvent, timer }
  waiters: [], // те, кто ждёт готовности уже запущенного сервиса
  buffer: "",
  lastError: null,
};

// Когда процесс уже запущен, но модель ещё грузится (большая Vosk — до 2 минут),
// кнопка «Голос» раньше отвечала мгновенным «не расслышал». Теперь ждём готовности.
function sttWaitReady(timeoutMs) {
  if (stt.ready) return Promise.resolve(true);
  if (!stt.proc) return Promise.resolve(false);
  return new Promise((resolve) => {
    const w = { resolve, timer: null };
    w.timer = setTimeout(() => {
      stt.waiters = stt.waiters.filter((x) => x !== w);
      resolve(false);
    }, timeoutMs);
    stt.waiters.push(w);
  });
}

function sttFlushWaiters(val) {
  const ws = stt.waiters;
  stt.waiters = [];
  for (const w of ws) {
    clearTimeout(w.timer);
    w.resolve(val);
  }
}

// stdin может быть уже закрыт, если процесс успел выйти (при закрытии окна):
// запись в мёртвый поток даёт асинхронную ошибку EPIPE и роняет главный процесс.
function pipeAlive(p) {
  return !!(p && p.stdin && !p.stdin.destroyed && p.stdin.writable && p.exitCode === null && !p.killed);
}

function sttSend(cmd) {
  if (!pipeAlive(stt.proc)) return false;
  try {
    stt.proc.stdin.write(cmd + "\n");
    return true;
  } catch {
    return false;
  }
}

function sileroSend(obj) {
  if (!pipeAlive(silero.proc)) return false;
  try {
    silero.proc.stdin.write(JSON.stringify(obj) + "\n");
    return true;
  } catch {
    return false;
  }
}

function finishPending(obj) {
  const p = stt.pending;
  if (!p) return;
  stt.pending = null;
  clearTimeout(p.timer);
  const text = String((obj && obj.text) || "").trim();
  if (text) {
    p.onEvent({ type: "done", text });
  } else {
    const e = obj && obj.error ? String(obj.error) : "";
    p.onEvent({ type: "error", text: e ? "не расслышал (" + e.slice(0, 80) + ")" : "ничего не расслышал" });
  }
  p.resolve(text);
}

function sttOnLine(line) {
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  if (j.ready === true) {
    stt.ready = true;
    sttFlushWaiters(true);
    if (stt.starting) {
      stt.starting.resolve(true);
      stt.starting = null;
    }
    return;
  }
  if (j.ready === false) {
    stt.lastError = j.error || "не загрузилась модель распознавания";
    sttFlushWaiters(false);
    if (stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
    return;
  }
  if (typeof j.text === "string") finishPending(j);
}

/**
 * Поднимает сервис распознавания (модель грузится в фоне).
 * Возвращает Promise<boolean> — готов ли.
 */
function startServer(cfg, log) {
  if (stt.proc) return sttWaitReady(180000);
  if (stt.starting) return stt.starting.promise;

  let resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  stt.starting = { resolve: resolveFn, promise };

  const script = fs.existsSync(STT_SCRIPT) ? STT_SCRIPT : cfg.sttScript;
  if (!script || !fs.existsSync(script)) {
    if (log) log("распознавание: нет bait-stt.py");
    stt.starting = null;
    resolveFn(false);
    return promise;
  }

  const args = pythonArgs(cfg, script, ["--serve", "--max-seconds", "20", "--silence", "1.5"]);
  if (cfg.sttModel) args.push("--model", cfg.sttModel);
  if (cfg.sttModelEn) args.push("--model-en", cfg.sttModelEn);
  let proc;
  try {
    proc = spawn(cfg.pythonExe, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    if (log) log("распознавание не запустилось: " + e.message);
    stt.starting = null;
    resolveFn(false);
    return promise;
  }
  stt.proc = proc;
  stt.ready = false;
  stt.buffer = "";
  proc.stdin.on("error", () => {});

  proc.on("error", (e) => {
    if (log) log("распознавание не запустилось: " + e.message);
    stt.proc = null;
    stt.ready = false;
    sttFlushWaiters(false);
    if (stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
  });

  proc.stdout.on("data", (c) => {
    stt.buffer += c.toString("utf8");
    let idx;
    while ((idx = stt.buffer.indexOf("\n")) >= 0) {
      const line = stt.buffer.slice(0, idx).trim();
      stt.buffer = stt.buffer.slice(idx + 1);
      if (line) sttOnLine(line);
    }
  });
  proc.stderr.on("data", (c) => {
    const s = c.toString("utf8");
    if (log && /ERROR/.test(s)) log("распознавание: " + s.trim().slice(0, 200));
  });
  proc.on("exit", (code) => {
    stt.proc = null;
    stt.ready = false;
    sttFlushWaiters(false);
    if (stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
    if (stt.pending) {
      const p = stt.pending;
      stt.pending = null;
      clearTimeout(p.timer);
      p.onEvent({ type: "error", text: "распознавание отключилось" });
      p.resolve("");
    }
    if (log) log(`распознавание: процесс вышел (${code})`);
  });

  // страховка: если модель не загрузилась за 3 минуты — не держим вечно
  const guard = setTimeout(() => {
    if (!stt.ready && stt.starting) {
      stt.starting.resolve(false);
      stt.starting = null;
    }
  }, 180000);
  promise.finally(() => clearTimeout(guard));

  return promise;
}

/**
 * Слушает микрофон до паузы и возвращает текст.
 */
async function listen(cfg, onEvent) {
  if (stt.pending) {
    onEvent({ type: "error", text: "уже слушаю" });
    return "";
  }
  const ok = await startServer(cfg);
  if (!ok) {
    onEvent({ type: "error", text: stt.lastError || "распознавание не готово" });
    return "";
  }
  onEvent({ type: "listening" });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (stt.pending) {
        const p = stt.pending;
        stt.pending = null;
        p.onEvent({ type: "error", text: "слишком долго" });
        p.resolve("");
      }
    }, 35000);
    stt.pending = { resolve, onEvent, timer };
    if (!sttSend("listen")) {
      stt.pending = null;
      clearTimeout(timer);
      onEvent({ type: "error", text: "распознавание не готово" });
      resolve("");
    }
  });
}

function cancelListen() {
  // процесс занят записью: команду отмены не поддерживаем, обрываем его
  if (stt.pending) {
    const p = stt.pending;
    stt.pending = null;
    clearTimeout(p.timer);
    p.resolve("");
    if (stt.proc) {
      try {
        stt.proc.kill();
      } catch {}
    }
  }
}

// ---------- озвучка ----------
let speakJobs = new Set();
let speakGen = 0;

function tmpFile(name) {
  return path.join(os.tmpdir(), "bait-" + name + "-" + process.pid);
}

function cleanForSpeech(text) {
  let t = String(text || "");
  t = t.replace(/```[\s\S]*?```/g, " ");
  t = t.replace(/`([^`]*)`/g, "$1");
  t = t.replace(/https?:\/\/\S+/g, " ");
  t = t.replace(/[*_#>]+/g, " ");
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  t = t.replace(/[|]/g, ", ");
  // оставляем границы строк: по ним голос делает паузу между новостями
  t = t.replace(/(\d[\d\s\u00a0,.]{1,40}USD)\s*\(\s*([-+]?[\d\s,.]*%\s*за сутки)/gi, "$1\n($2").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();
  // в чате английские слова остаются как есть, а на слух их надо прочитать по-русски
  t = englishForSpeech(t).replace(/[^\S\n]+/g, " ").trim();
  // длинные ответы (например, 12 новостей) читаем целиком, но без бесконечности
  if (t.length > 3000) t = t.slice(0, 3000).replace(/\s+\S*$/, "") + "… дальше на экране.";
  return t;
}

// ---------- английские слова в озвучке ----------
// Русский голос не читает латиницу: слово просто пропадает или звучит обрывком.
// Поэтому для озвучки переводим известные термины, а остальное читаем русскими буквами.
const EN_TERMS = {
  bitcoin: "биткоин",
  btc: "биткоин",
  ethereum: "эфириум",
  eth: "эфириум",
  ether: "эфир",
  solana: "солана",
  binance: "бинанс",
  bnb: "бинанс коин",
  ton: "тон",
  toncoin: "тонкоин",
  telegram: "телеграм",
  tether: "тетер",
  usdt: "ю-эс-ди-ти",
  usdc: "ю-эс-ди-си",
  ripple: "рипл",
  xrp: "икс-ар-пи",
  dogecoin: "доджкоин",
  cardano: "кардано",
  polkadot: "полкадот",
  avalanche: "аваланч",
  polygon: "полигон",
  arbitrum: "арбитрум",
  chainlink: "чейнлинк",
  litecoin: "лайткоин",
  monero: "монеро",
  tron: "трон",
  shiba: "шиба",
  coinbase: "коинбейс",
  kraken: "кракен",
  sec: "комиссия по ценным бумагам",
  etf: "биржевой фонд",
  fed: "федеральная резервная система",
  fomc: "комитет по открытым рынкам",
  gdp: "валовой внутренний продукт",
  cpi: "индекс потребительских цен",
  ai: "искусственный интеллект",
  api: "эй-пи-ай",
  nft: "эн-эф-ти",
  defi: "дефи",
  dao: "дао",
  ico: "ай-си-о",
  ceo: "генеральный директор",
  cfo: "финансовый директор",
  congress: "конгресс",
  congressional: "конгресса",
  senator: "сенатор",
  senators: "сенаторы",
  senate: "сенат",
  representative: "представитель",
  house: "палата представителей",
  white: "белый",
  trump: "трамп",
  biden: "байден",
  harris: "харрис",
  musk: "маск",
  elon: "илон",
  putin: "путин",
  zelensky: "зеленский",
  european: "европейский",
  europe: "европа",
  america: "америка",
  american: "американский",
  china: "китай",
  chinese: "китайский",
  japan: "япония",
  japanese: "японский",
  dollar: "доллар",
  dollars: "долларов",
  euro: "евро",
  pound: "фунт",
  yen: "иена",
  court: "суд",
  judge: "судья",
  justice: "правосудие",
  federal: "федеральный",
  reserve: "резерв",
  inflation: "инфляция",
  rate: "ставка",
  rates: "ставки",
  market: "рынок",
  markets: "рынки",
  price: "цена",
  prices: "цены",
  rally: "ралли",
  bull: "бычий",
  bear: "медвежий",
  trade: "торговля",
  trader: "трейдер",
  trading: "торговля",
  exchange: "биржа",
  wallet: "кошелёк",
  mining: "майнинг",
  miner: "майнер",
  halving: "халвинг",
  blockchain: "блокчейн",
  crypto: "крипта",
  cryptocurrency: "криптовалюта",
  token: "токен",
  tokens: "токены",
  coin: "монета",
  coins: "монеты",
  hack: "взлом",
  hacked: "взломан",
  hacker: "хакер",
  lawsuit: "иск",
  regulation: "регулирование",
  report: "отчёт",
  news: "новости",
  update: "обновление",
  launch: "запуск",
  partnership: "партнёрство",
  approval: "одобрение",
  rejected: "отклонён",
  approved: "одобрен",
  cat: "кот",
  cats: "коты",
  dog: "собака",
  dogs: "собаки",
  house: "дом",
  home: "дом",
  going: "идёт",
  go: "идти",
  went: "пошёл",
  came: "пришёл",
  said: "сказал",
  says: "говорит",
  hello: "привет",
  world: "мир",
  love: "любовь",
  money: "деньги",
  bank: "банк",
  banks: "банки",
  government: "правительство",
  president: "президент",
  minister: "министр",
  war: "война",
  peace: "мир",
  oil: "нефть",
  gas: "газ",
  gold: "золото",
  stock: "акция",
  stocks: "акции",
  shares: "акции",
  company: "компания",
  companies: "компании",
  billion: "миллиард",
  million: "миллион",
  percent: "процентов",
  today: "сегодня",
  tomorrow: "завтра",
  yesterday: "вчера",
  week: "неделя",
  month: "месяц",
  year: "год",
  good: "хорошо",
  bad: "плохо",
  big: "большой",
  small: "маленький",
  new: "новый",
  old: "старый",
  first: "первый",
  last: "последний",
  top: "топ",
  more: "больше",
  less: "меньше",
  up: "вверх",
  down: "вниз",
  all: "все",
  time: "время",
  day: "день",
  night: "ночь",
  morning: "утро",
  people: "люди",
  person: "человек",
  country: "страна",
  city: "город",
  water: "вода",
  food: "еда",
  car: "машина",
  book: "книга",
  work: "работа",
  school: "школа",
  friend: "друг",
  family: "семья",
  the: "",
  and: "и",
  of: "",
  to: "",
  in: "в",
  on: "на",
  for: "для",
  with: "с",
  is: "это",
  are: "это",
  was: "был",
  were: "были",
  be: "быть",
  been: "был",
  not: "не",
  have: "есть",
  has: "есть",
  had: "имел",
  will: "будет",
  would: "бы",
  can: "может",
  could: "мог",
  should: "должен",
  may: "может",
  might: "может",
  must: "должен",
  this: "этот",
  that: "тот",
  these: "эти",
  those: "те",
  it: "оно",
  at: "в",
  from: "из",
  by: "к",
  as: "как",
  than: "чем",
  then: "тогда",
  there: "там",
  their: "их",
  they: "они",
  we: "мы",
  you: "ты",
  i: "я",
  he: "он",
  she: "она",
  his: "его",
  her: "её",
  its: "его",
  our: "наш",
  my: "мой",
  me: "мне",
  us: "нам",
  them: "им",
  who: "кто",
  what: "что",
  when: "когда",
  where: "где",
  why: "почему",
  how: "как",
  but: "но",
  or: "или",
  if: "если",
  because: "потому что",
  about: "о",
  after: "после",
  before: "до",
  over: "над",
  under: "под",
  between: "между",
  during: "во время",
  against: "против",
  while: "пока",
  also: "также",
  just: "просто",
  only: "только",
  very: "очень",
  now: "сейчас",
  still: "всё ещё",
  even: "даже",
  translate: "переведи",
  translation: "перевод",
  a: "",
  an: "",
  am: "",
  do: "делать",
  does: "делает",
  did: "сделал",
  "don't": "не",
  "can't": "не может",
  "it's": "это",
  "i'm": "я",
  "that's": "это",
  don: "не",
  cannot: "не может",
  know: "знаю",
  knew: "знал",
  think: "думаю",
  want: "хочу",
  need: "нужно",
  like: "нравится",
  see: "вижу",
  look: "смотреть",
  make: "делать",
  take: "взять",
  give: "дать",
  come: "приходить",
  get: "получить",
  your: "твой",
  apple: "яблоко",
  tree: "дерево",
  sun: "солнце",
  sky: "небо",
  rain: "дождь",
  snow: "снег",
  wind: "ветер",
};

const EN_LETTERS = {
  a: "эй", b: "би", c: "си", d: "ди", e: "и", f: "эф", g: "джи", h: "эйч",
  i: "ай", j: "джей", k: "кей", l: "эл", m: "эм", n: "эн", o: "оу", p: "пи",
  q: "кью", r: "ар", s: "эс", t: "ти", u: "ю", v: "ви", w: "дабл-ю",
  x: "экс", y: "уай", z: "зет",
};

const EN_RULES = [
  [/sh/g, "ш"], [/ch/g, "ч"], [/ph/g, "ф"], [/th/g, "т"], [/ck/g, "к"],
  [/qu/g, "кв"], [/oo/g, "у"], [/ee/g, "и"], [/ea/g, "и"], [/ai/g, "эй"],
  [/ay/g, "эй"], [/ey/g, "ей"], [/ou/g, "оу"], [/au/g, "ау"], [/x/g, "кс"],
  [/j/g, "дж"], [/w/g, "в"], [/c(?=[eiy])/g, "с"], [/c/g, "к"],
  [/a/g, "а"], [/e/g, "е"], [/i/g, "и"], [/o/g, "о"], [/u/g, "у"],
  [/y/g, "и"], [/g/g, "г"], [/h/g, "х"], [/b/g, "б"], [/d/g, "д"], [/f/g, "ф"],
  [/k/g, "к"], [/l/g, "л"], [/m/g, "м"], [/n/g, "н"], [/p/g, "п"], [/r/g, "р"],
  [/s/g, "с"], [/t/g, "т"], [/v/g, "в"], [/z/g, "з"], [/q/g, "к"],
];

function translitWord(w) {
  let s = String(w).toLowerCase();
  for (const [re, to] of EN_RULES) s = s.replace(re, to);
  return s.replace(/(.)\1+/g, "$1");
}

function englishForSpeech(text) {
  return String(text || "").replace(/\b[A-Za-z][A-Za-z'’\-]*\b/g, (word) => {
    const low = word.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(EN_TERMS, low)) return EN_TERMS[low];
    // аббревиатуры читаем по буквам: BTC, ETF, SEC
    if (/^[A-Z]{2,5}$/.test(word)) {
      return word
        .toLowerCase()
        .split("")
        .map((c) => EN_LETTERS[c] || c)
        .join(" ");
    }
    return translitWord(word);
  });
}

// ---------- числа словами (нейроголос Silero не читает цифры) ----------
const RU_ONES_M = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const RU_ONES_F = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const RU_TEENS = [
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
];
const RU_TENS = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const RU_HUNDREDS = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];
const RU_MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];
// родительный падеж чисел: «до восьми метров», «из пяти»
const RU_ONES_GEN = ["ноль", "одного", "двух", "трёх", "четырёх", "пяти", "шести", "семи", "восьми", "девяти"];
const RU_TEENS_GEN = [
  "десяти", "одиннадцати", "двенадцати", "тринадцати", "четырнадцати",
  "пятнадцати", "шестнадцати", "семнадцати", "восемнадцати", "девятнадцати",
];
const RU_TENS_GEN = ["", "", "двадцати", "тридцати", "сорока", "пятидесяти", "шестидесяти", "семидесяти", "восьмидесяти", "девяноста"];
const RU_HUNDREDS_GEN = ["", "ста", "двухсот", "трёхсот", "четырёхсот", "пятисот", "шестисот", "семисот", "восьмисот", "девятисот"];
// день месяца порядковым числительным среднего рода: «двадцать девятое декабря»
const RU_DAYS_ORD = [
  "", "первое", "второе", "третье", "четвёртое", "пятое", "шестое", "седьмое", "восьмое", "девятое",
  "десятое", "одиннадцатое", "двенадцатое", "тринадцатое", "четырнадцатое", "пятнадцатое",
  "шестнадцатое", "семнадцатое", "восемнадцатое", "девятнадцатое", "двадцатое",
  "двадцать первое", "двадцать второе", "двадцать третье", "двадцать четвёртое", "двадцать пятое",
  "двадцать шестое", "двадцать седьмое", "двадцать восьмое", "двадцать девятое", "тридцатое", "тридцать первое",
];

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

function triad(n, female) {
  const out = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) out.push(RU_HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    out.push(RU_TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) out.push(RU_TENS[t]);
    if (o) out.push((female ? RU_ONES_F : RU_ONES_M)[o]);
  }
  return out.join(" ");
}

function numToWords(n) {
  const neg = n < 0;
  let v = Math.abs(Math.floor(n));
  if (v === 0) return "ноль";
  if (v >= 1e12) return String(n);
  const out = [];
  const groups = [
    { size: 1e9, names: ["миллиард", "миллиарда", "миллиардов"], female: false },
    { size: 1e6, names: ["миллион", "миллиона", "миллионов"], female: false },
    { size: 1e3, names: ["тысяча", "тысячи", "тысяч"], female: true },
  ];
  for (const g of groups) {
    const k = Math.floor(v / g.size);
    v %= g.size;
    if (!k) continue;
    out.push((triad(k, g.female) + " " + plural(k, g.names[0], g.names[1], g.names[2])).trim());
  }
  if (v) out.push(triad(v, false));
  const words = out.join(" ").replace(/\s+/g, " ").trim();
  return neg ? "минус " + words : words;
}

function numWordsSmart(raw) {
  const s = String(raw).replace(/\s/g, "").replace(",", ".");
  const n = Number(s);
  if (!isFinite(n) || Math.abs(n) >= 1e12) return String(raw);
  if (Number.isInteger(n)) return numToWords(n);
  const parts = s.split(".");
  const frac = (parts[1] || "").split("").map((d) => numToWords(Number(d))).join(" ");
  return numToWords(Number(parts[0])) + " запятая " + frac;
}

// число в родительном падеже для «до N метров», «из N»
function genitiveNumber(raw) {
  const s = String(raw).replace(",", ".").trim();
  const neg = s.startsWith("-");
  const n = Math.abs(Math.floor(Number(s)));
  if (!Number.isFinite(n)) return String(raw);
  if (n === 0) return "ноль";
  if (n >= 1000) return numToWords(n);
  const out = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) out.push(RU_HUNDREDS_GEN[h]);
  if (rest >= 10 && rest < 20) out.push(RU_TEENS_GEN[rest - 10]);
  else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) out.push(RU_TENS_GEN[t]);
    if (o) out.push(RU_ONES_GEN[o]);
  }
  return (neg ? "минус " : "") + out.join(" ");
}

// ---------- время чч:мм словами (нейроголос Silero «20:00» читает как «двадцать ноль») ----------
// словоформы часов: именительный (без предлога / в, на, около), родительный (с, со, до, от, из), дательный (к)
// слова без «+» — ударения ставит stress.apply (FIXED-словарь числительных) уже после этого преобразования
const RU_HOUR_NOM = {
  0: "ноль", 1: "один", 2: "два", 3: "три", 4: "четыре", 5: "пять", 6: "шесть",
  7: "семь", 8: "восемь", 9: "девять", 10: "десять", 11: "одиннадцать", 12: "двенадцать",
  13: "тринадцать", 14: "четырнадцать", 15: "пятнадцать", 16: "шестнадцать", 17: "семнадцать",
  18: "восемнадцать", 19: "девятнадцать", 20: "двадцать", 21: "двадцать один",
  22: "двадцать два", 23: "двадцать три",
};
const RU_HOUR_GEN = {
  0: "ноля", 1: "одного", 2: "двух", 3: "трёх", 4: "четырёх", 5: "пяти", 6: "шести",
  7: "семи", 8: "восьми", 9: "девяти", 10: "десяти", 11: "одиннадцати", 12: "двенадцати",
  13: "тринадцати", 14: "четырнадцати", 15: "пятнадцати", 16: "шестнадцати", 17: "семнадцати",
  18: "восемнадцати", 19: "девятнадцати", 20: "двадцати", 21: "двадцати одного",
  22: "двадцати двух", 23: "двадцати трёх",
};
const RU_HOUR_DAT = {
  0: "нулю", 1: "одному", 2: "двум", 3: "трём", 4: "четырём", 5: "пяти", 6: "шести",
  7: "семи", 8: "восьми", 9: "девяти", 10: "десяти", 11: "одиннадцати", 12: "двенадцати",
  13: "тринадцати", 14: "четырнадцати", 15: "пятнадцати", 16: "шестнадцати", 17: "семнадцати",
  18: "восемнадцати", 19: "девятнадцати", 20: "двадцати", 21: "двадцати одному",
  22: "двадцати двум", 23: "двадцати трём",
};
// минуты всегда именительный: 00 «ноль ноль» (оба слова!), 01-09 «ноль X», 21/22/31/41/51 женский род
const RU_MIN_ONES_M = { 1: "один", 2: "два", 3: "три", 4: "четыре", 5: "пять", 6: "шесть", 7: "семь", 8: "восемь", 9: "девять" };
const RU_MIN_ONES_F = { 1: "одна", 2: "две", 3: "три", 4: "четыре", 5: "пять", 6: "шесть", 7: "семь", 8: "восемь", 9: "девять" };
const RU_MIN_TEENS = { 10: "десять", 11: "одиннадцать", 12: "двенадцать", 13: "тринадцать", 14: "четырнадцать", 15: "пятнадцать", 16: "шестнадцать", 17: "семнадцать", 18: "восемнадцать", 19: "девятнадцать" };
const RU_MIN_TENS = { 2: "двадцать", 3: "тридцать", 4: "сорок", 5: "пятьдесят", 6: "шестьдесят", 7: "семьдесят", 8: "восемьдесят", 9: "девяносто" };

function minuteWords(mv) {
  const m = Number(mv);
  if (m === 0) return "ноль ноль";
  if (m < 10) return "ноль " + (RU_MIN_ONES_M[m] || numToWords(m));
  if (m >= 10 && m < 20) return RU_MIN_TEENS[m] || numToWords(m);
  const t = Math.floor(m / 10), o = m % 10;
  let out = RU_MIN_TENS[t] || numToWords(t * 10);
  if (o) out += " " + (RU_MIN_ONES_F[o] || numToWords(o));
  return out;
}

function hourWord(hv, prep) {
  const h = Number(hv);
  if (/^(с|со|до|от|из)$/i.test(prep || "")) return RU_HOUR_GEN[h] || RU_HOUR_NOM[h] || numToWords(h);
  if (/^к$/i.test(prep || "")) return RU_HOUR_DAT[h] || RU_HOUR_NOM[h] || numToWords(h);
  return RU_HOUR_NOM[h] || numToWords(h);
}

/**
 * Переводит цифры, время, проценты и даты в слова: нейроголос Silero цифры не читает.
 */
function numbersToWords(text) {
  let t = String(text || "");
  // даты дд.мм.гггг: «29.12.2026» -> «двадцать девятое декабря 2026»
  t = t.replace(/\b(\d{1,2})\.(\d{2})\.(\d{4})\b/g, (m, d, mo, y) => {
    const di = Number(d), mi = Number(mo);
    if (di < 1 || di > 31 || mi < 1 || mi > 12) return m;
    return " " + RU_DAYS_ORD[di] + " " + RU_MONTHS[mi - 1] + " " + y + " ";
  });
  // даты дд.мм без года (прогноз погоды): «29.12» -> «двадцать девятое декабря»
  // месяц только из двух цифр, чтобы не задеть дроби вроде «Kp 5.7»
  t = t.replace(/(^|[,\s(])(\d{1,2})\.(\d{2})(?![.\d])(?=\s*[:.,;)\s]|$)/g, (m, pre, d, mo) => {
    const di = Number(d), mi = Number(mo);
    if (di < 1 || di > 31 || mi < 1 || mi > 12) return m;
    return pre + " " + RU_DAYS_ORD[di] + " " + RU_MONTHS[mi - 1] + " ";
  });
  // даты гггг-мм-дд
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => {
    const mi = Number(mo);
    if (mi < 1 || mi > 12) return m;
    return " " + Number(d) + " " + RU_MONTHS[mi - 1] + " " + y + " ";
  });
  // разряды: «1 107 409», «63,000» — убираем разделители, оставляем целое число
  t = t.replace(/\b\d{1,3}(?:[ \u00a0]\d{3})+\b/g, (m) => m.replace(/[ \u00a0]/g, ""));
  t = t.replace(/\b\d{1,3}(?:,\d{3})+\b/g, (m) => m.replace(/,/g, ""));
  // знаки валют: «$63000» → «63000 долларов», «1 107 ₽» → «1 107 рублей»
  const NUM = "(\\d+(?:[.,]\\d+)?)";
  const CUR = [
    ["\\$", "долларов"],
    ["€", "евро"],
    ["₽", "рублей"],
    ["£", "фунтов"],
    ["¥", "иен"],
  ];
  for (const [sym, word] of CUR) {
    t = t.replace(new RegExp(sym + "\\s*" + NUM, "g"), (m, num) => " " + num + " " + word + " ");
    t = t.replace(new RegExp(NUM + "\\s*" + sym, "g"), (m, num) => " " + num + " " + word + " ");
  }
  t = t.replace(/[₴₸₼₩₹]/g, " ");
  t = t.replace(/[$€₽£¥]/g, " ");
  // время чч:мм[:сс] — падеж часа по предлогу перед временем; минуты именительный, 00 «ноль ноль» (оба слова)
  t = t.replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (m, h, mi, s, idx) => {
    const hv = Number(h), mv = Number(mi);
    if (hv > 23 || mv > 59) return m; // вне 0-23:00-59 — не трогаем (даты без двоеточия и здесь не матчится)
    const before = t.slice(Math.max(0, idx - 16), idx);
    const prep = (before.match(/(?:^|[^а-яёa-z0-9])(с|со|до|от|из|к|в|на|около)\s*$/i) || [])[1];
    let out = hourWord(hv, prep) + " " + minuteWords(mv);
    if (s) out += " " + numToWords(Number(s));
    return " " + out + " ";
  });
  // единицы измерения: «500 г» → «500 грамм», «250 мл» → «250 миллилитров», «178 ккал» → «178 калорий»
  t = t.replace(/\b(\d{4})\s*г\./g, "$1 год");
  t = t.replace(
    /(\d+(?:[.,]\d+)?)\s*(ккал|мл|мг|кг|гр|г|л|шт)\.?(?![а-яёa-z])/gi,
    (m, num, unit) => {
      const n = Number(String(num).replace(",", "."));
      const u = String(unit).toLowerCase();
      // «2026 г.» — это год, а не граммы
      if ((u === "г" || u === "гр") && n >= 1000) return m;
      if (u === "ккал") return " " + num + " " + plural(n, "калория", "калории", "калорий") + " ";
      if (u === "мл") return " " + num + " " + plural(n, "миллилитр", "миллилитра", "миллилитров") + " ";
      if (u === "мг") return " " + num + " " + plural(n, "миллиграмм", "миллиграмма", "миллиграммов") + " ";
      if (u === "кг") return " " + num + " " + plural(n, "килограмм", "килограмма", "килограммов") + " ";
      if (u === "л") return " " + num + " " + plural(n, "литр", "литра", "литров") + " ";
      if (u === "шт") return " " + num + " " + plural(n, "штука", "штуки", "штук") + " ";
      return " " + num + " " + plural(n, "грамм", "грамма", "грамм") + " ";
    },
  );
  // проценты: дробная часть - словами как целое (ведущие нули отбрасываются: 05 -> пять)
  const pctWords = (raw) => {
    const s = String(raw).replace(",", ".").trim();
    const dotS = s.indexOf(".");
    const sign = s.startsWith("-") ? "минус " : (s.startsWith("+") ? "плюс " : "");
    const ab = s.replace(/^[+-]/, "");
    const dot = ab.indexOf(".");
    const fracToS = (n) => { const U = ["ноль","один","два","три","четыре","пять","шесть","семь","восемь","девять","десять","одиннадцать","двенадцать","тринадцать","четырнадцать","пятнадцать","шестнадцать","семнадцать","восемнадцать","девятнадцать"]; const D = ["","десять","двадцать","тридцать","сорок","пятьдесят","шестьдесят","семьдесят","восемьдесят","девяносто"]; if (n >= 100) return String(n); if (n < 20) return U[n] || String(n); const d = Math.floor(n / 10), u = n % 10; return D[d] + (u ? " " + U[u] : ""); };
    const iw = (typeof numWordsSmart === "function" ? numWordsSmart(ab.slice(0, dot < 0 ? ab.length : dot)) : null) || "ноль";
    if (dot < 0) { const n = Number(s) || 0; const pw = (typeof numWordsSmart === "function") ? numWordsSmart(s) : null; return " " + (pw || "") + " " + plural(n, "процент", "процента", "процентов") + " "; }
    const frRaw = ab.slice(dot + 1).replace(/^0+/, "") || "0";
    const frNum = Number(frRaw) || 0;
    if (frNum === 0) { const n = Number(ab.slice(0, dot)) || 0; const pw = (typeof numWordsSmart === "function" ? numWordsSmart(ab.slice(0, dot)) : null); return " " + sign + (pw || "") + " " + plural(n, "процент", "процента", "процентов") + " "; }
    const fw = fracToS(frNum) || "ноль";
    return " " + sign + iw + " и " + fw + " процента ";
  };
  t = t.replace(/(-?\d+(?:[.,]\d+)?)\s*%/g, (m, num) => pctWords(num));

  // знаки действий — словами. Иначе Silero не читает «-» и «=» и теряет часть фразы,
  // а пример «2932 - 2000 = 932» должен звучать целиком:
  // «две тысячи девятьсот тридцать два минус две тысячи будет девятьсот тридцать два»
  t = t.replace(/(\d)\s*[-−–—]\s*(\d)/g, "$1 минус $2");
  t = t.replace(/\s*[×*]\s*/g, " умножить на ");
  // «·» в КБЖУ — это разделитель, а не умножение
  t = t.replace(/\s*[·•]\s*/g, ", ");
  // «~178» — примерно
  t = t.replace(/~\s*(?=\d)/g, "около ");
  t = t.replace(/\s*÷\s*/g, " разделить на ");
  t = t.replace(/([\d)])\s*\/\s*(\d)/g, "$1 разделить на $2");
  t = t.replace(/\s*\^\s*/g, " в степени ");
  t = t.replace(/\s*√\s*/g, " корень из ");
  t = t.replace(/\s*=\s*/g, " будет ");
  t = t.replace(/\s*\+\s*/g, " плюс ");
  // «до 8 метров» -> «до восьми метров», «0 из 5» -> «ноль из пяти»
  // \b с кириллицей не работает, поэтому границы слова задаём явным просмотром назад
  t = t.replace(/(?<![а-яёa-z])(до)\s+(\d+)(?=\s+(?:метр|градус|миллиметр|процент|мм|км|м\/с|м(?![а-яёa-z])))/gi, (m, prep, num) => " " + prep + " " + genitiveNumber(num) + " ");
  t = t.replace(/(?<![а-яёa-z])(из)\s+(\d+)(?![0-9])/gi, (m, prep, num) => " " + prep + " " + genitiveNumber(num) + " ");
  // обычные числа
  t = t.replace(/-?\d+(?:[.,]\d+)?/g, (m) => " " + numWordsSmart(m) + " ");
  // лишние символы
  t = t.replace(/[№#]/g, " ");
  t = t.replace(/[()\[\]]/g, " ");
  t = t.replace(/\s+([,.;:!?])/g, "$1");
  return t.replace(/\s+/g, " ").trim();
}

/**
 * Список системных голосов SAPI (для выбора в окне).
 */
function listVoices() {
  return new Promise((resolve) => {
    const script = fs.existsSync(VOICES_SCRIPT) ? VOICES_SCRIPT : "";
    if (!script) return resolve([]);
    execFile(
      PS_EXE,
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script],
      { windowsHide: true, timeout: 20000, encoding: "utf8" },
      (err, stdout) => {
        if (err) return resolve([]);
        try {
          const j = JSON.parse(String(stdout || "").trim());
          const list = Array.isArray(j) ? j : [j];
          resolve(list.map((x) => String(x)).filter(Boolean));
        } catch {
          resolve([]);
        }
      },
    );
  });
}

function stopSpeak() {
  speakGen++;
  for (const p of speakJobs) {
    try {
      execFile(TASKKILL, ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true }, () => {});
    } catch {}
  }
  speakJobs.clear();
}

function speak(cfg, text, onEvent) {
  const clean = cleanForSpeech(text);
  if (!clean || clean.length < 2) return;
  stopSpeak();
  const gen = speakGen;
  const who = String(cfg.voiceName || "");
  if (who.startsWith("silero:")) return speakSilero(cfg, who.slice(7), clean, onEvent, gen);
  return speakSapi(cfg, clean, onEvent);
}

function speakSapi(cfg, clean, onEvent) {
  const file = tmpFile("say") + ".txt";
  try {
    fs.writeFileSync(file, clean.replace(/[\u0001\u0002\u0003]/g, " "), "utf8");
  } catch (e) {
    if (onEvent) onEvent({ type: "error", text: "озвучка: " + e.message });
    return;
  }

  const sapiVoice = String(cfg.voiceName || "").startsWith("silero:") ? "" : cfg.voiceName || "";
  const args = [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-WindowStyle", "Hidden",
    "-File", SPEAK_SCRIPT,
    "-TextFile", file,
    "-VoiceName", sapiVoice,
    "-Rate", String(cfg.voiceRate || 0),
  ];

  let proc;
  try {
    proc = spawn(PS_EXE, args, { windowsHide: true, stdio: "ignore" });
  } catch (e) {
    if (onEvent) onEvent({ type: "error", text: "озвучка: " + e.message });
    return;
  }
  speakJobs.add(proc);
  if (onEvent) onEvent({ type: "speak_start" });
  proc.on("error", (e) => {
    speakJobs.delete(proc);
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "error", text: "озвучка не запустилась: " + e.message });
    if (onEvent) onEvent({ type: "speak_end" });
  });
  proc.on("exit", () => {
    speakJobs.delete(proc);
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "speak_end" });
  });
}

// ---------- нейроголос Silero (сервис на своём Python + torch) ----------
const silero = {
  proc: null,
  ready: false,
  starting: null,
  buffer: "",
  pending: null,
  speakers: [],
};

function sileroHub(cfg) {
  const root = cfg.voiceRuntime || path.join(__dirname, "..", "voice-runtime");
  const p = path.join(root, "silero", "hub");
  return fs.existsSync(p) ? p : "";
}

function sileroOnLine(line) {
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  if (j.ready === true) {
    silero.ready = true;
    silero.speakers = Array.isArray(j.speakers) ? j.speakers : [];
    if (silero.starting) {
      silero.starting.resolve(true);
      silero.starting = null;
    }
    return;
  }
  if (j.ready === false) {
    if (silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
    return;
  }
  const p = silero.pending;
  if (p) {
    silero.pending = null;
    clearTimeout(p.timer);
    p.resolve(j);
  }
}

function startSilero(cfg) {
  if (silero.proc) return Promise.resolve(silero.ready);
  if (silero.starting) return silero.starting.promise;

  let resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  silero.starting = { resolve: resolveFn, promise };

  if (!fs.existsSync(SILERO_SCRIPT)) {
    silero.starting = null;
    resolveFn(false);
    return promise;
  }

  const extra = ["--serve"];
  const hub = sileroHub(cfg);
  if (hub) extra.push("--hub", hub);

  let proc;
  try {
    proc = spawn(cfg.pythonExe, pythonArgs(cfg, SILERO_SCRIPT, extra), { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  } catch {
    silero.starting = null;
    resolveFn(false);
    return promise;
  }
  silero.proc = proc;
  silero.ready = false;
  silero.buffer = "";
  proc.stdin.on("error", () => {});

  proc.on("error", () => {
    silero.proc = null;
    silero.ready = false;
    if (silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
  });

  proc.stdout.on("data", (c) => {
    silero.buffer += c.toString("utf8");
    let idx;
    while ((idx = silero.buffer.indexOf("\n")) >= 0) {
      const line = silero.buffer.slice(0, idx).trim();
      silero.buffer = silero.buffer.slice(idx + 1);
      if (line) sileroOnLine(line);
    }
  });
  proc.stderr.on("data", () => {});
  proc.on("exit", () => {
    silero.proc = null;
    silero.ready = false;
    silero.speakers = [];
    if (silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
    const p = silero.pending;
    if (p) {
      silero.pending = null;
      clearTimeout(p.timer);
      p.resolve(null);
    }
  });

  const guard = setTimeout(() => {
    if (!silero.ready && silero.starting) {
      silero.starting.resolve(false);
      silero.starting = null;
    }
  }, 90000);
  promise.finally(() => clearTimeout(guard));

  return promise;
}

function sileroSay(cfg, text, speaker) {
  return startSilero(cfg).then((ok) => {
    if (!ok || !silero.proc) return null;
    const out = tmpFile("tts-" + Date.now()) + ".wav";
    const rate = Math.max(-10, Math.min(10, Number(cfg.voiceRate) || 0));
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (silero.pending) {
          silero.pending = null;
          resolve(null);
        }
      }, 90000);
      silero.pending = {
        timer,
        resolve: (j) => resolve(j && j.ok ? out : null),
      };
      if (!sileroSend({ text, out, speaker, rate })) {
        silero.pending = null;
        clearTimeout(timer);
        resolve(null);
      }
    });
  });
}

async function speakSilero(cfg, speaker, clean, onEvent, gen) {
  if (onEvent) onEvent({ type: "speak_start" });
  // Silero не читает цифры («12:34» вообще даёт пустой wav) — переводим их в слова.
  // Границы строк превращаем в маркер: по нему сервис вставит паузу между новостями.
  // Номер новости («1.») помечаем отдельным маркером — после него пауза 1 секунда.
  const numbered = clean
    .replace(/^(\d+)[.)]\s+/gm, "$1. \u0002")
    .replace(/\n+/g, " \u0001 ");
  const sayText = (numbersToWords(numbered) || numbered)
    .replace(/[ \t]+/g, " ")
    .trim();
  // Silero понимает «+» перед ударной гласной: «белк+и», «б+елки».
  // Разбираем омографы по смыслу фразы (stress.js), иначе голос путает.
  const stressedText = stress.apply(sayText);
  let wav = null;
  try {
    wav = await sileroSay(cfg, stressedText, speaker);
  } catch {
    wav = null;
  }
  if (gen !== speakGen) {
    if (wav) {
      try {
        fs.unlinkSync(wav);
      } catch {}
    }
    return; // озвучку отменили
  }
  if (!wav) {
    if (onEvent) onEvent({ type: "speak_end" });
    // нейроголос не смог — читаем системным, чтобы ответ не остался без звука
    speakSapi(cfg, clean, onEvent);
    return;
  }
  playWav(wav, onEvent);
}

function playWav(file, onEvent) {
  let proc;
  try {
    proc = spawn(
      PS_EXE,
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", PLAY_SCRIPT, "-Path", file],
      { windowsHide: true, stdio: "ignore" },
    );
  } catch {
    if (onEvent) onEvent({ type: "speak_end" });
    return;
  }
  speakJobs.add(proc);
  proc.on("error", () => {
    speakJobs.delete(proc);
    if (onEvent) onEvent({ type: "speak_end" });
  });
  proc.on("exit", () => {
    speakJobs.delete(proc);
    try {
      fs.unlinkSync(file);
    } catch {}
    if (onEvent) onEvent({ type: "speak_end" });
  });
}

// ---------- список голосов для окна ----------
const SILERO_CHOICES = [
  { value: "silero:eugene", title: "Евгений (нейро)" },
  { value: "silero:aidar", title: "Айдар (нейро)" },
  { value: "silero:baya", title: "Бая (нейро)" },
  { value: "silero:kseniya", title: "Ксения (нейро)" },
];

async function voiceChoices() {
  const system = await listVoices();
  const out = SILERO_CHOICES.slice();
  for (const name of system) out.push({ value: name, title: name });
  return out;
}

function stop() {
  stopSpeak();
  if (silero.proc) {
    sileroSend({ quit: true });
    const pid = silero.proc.pid;
    setTimeout(() => {
      if (silero.proc && silero.proc.pid === pid) {
        try {
          silero.proc.kill();
        } catch {}
      }
    }, 1500);
  }
  if (stt.proc) {
    sttSend("quit");
    const pid = stt.proc.pid;
    setTimeout(() => {
      if (stt.proc && stt.proc.pid === pid) {
        try {
          stt.proc.kill();
        } catch {}
      }
    }, 1500);
  }
}

module.exports = {
  listen,
  cancelListen,
  speak,
  stop,
  stopSpeak,
  startServer,
  cleanForSpeech,
  englishForSpeech,
  listVoices,
  voiceChoices,
  numbersToWords,
};
