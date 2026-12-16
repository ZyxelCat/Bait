// calc.js — калькулятор Байта: считает точно и без модели.
// Зачем: слабая модель ошибается в арифметике (2932-2150 -> 1782), поэтому
// простые примеры считаем кодом, а модель только пересказывает готовое число.

// ---------- числа словами ----------
const NUM_WORDS = {
  ноль: 0, нуль: 0, один: 1, одна: 1, одно: 1, два: 2, две: 2, три: 3, четыре: 4,
  пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11,
  двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16,
  семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, тридцать: 30,
  сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80,
  девяносто: 90, сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500,
  шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900, тысяча: 1000,
};

const WORD_OPS = [
  [/корень\s+из/gi, " sqrt "],
  [/в\s+квадрате/gi, " ^2 "],
  [/в\s+кубе/gi, " ^3 "],
  [/в\s+степени/gi, " ^ "],
  [/умнож(?:ь|ить)\s+(\d+(?:[.,]\d+)?)\s+на\s+/gi, "$1 * "],
  [/раздел(?:и|ить)\s+(\d+(?:[.,]\d+)?)\s+на\s+/gi, "$1 / "],
  [/подел(?:и|ить)\s+(\d+(?:[.,]\d+)?)\s+на\s+/gi, "$1 / "],
  [/плюс/gi, " + "],
  [/минус/gi, " - "],
  [/умножить\s+на/gi, " * "],
  [/умножь\s+на/gi, " * "],
  [/умножить/gi, " * "],
  [/умножь/gi, " * "],
  [/разделить\s+на/gi, " / "],
  [/раздели\s+на/gi, " / "],
  [/поделить\s+на/gi, " / "],
  [/делить\s+на/gi, " / "],
  [/разделить/gi, " / "],
  [/поделить/gi, " / "],
  [/прибавить/gi, " + "],
  [/отнять/gi, " - "],
  [/вычесть/gi, " - "],
];

// служебные слова, которые пользователь пишет перед примером
const LEAD_WORDS =
  /^(?:\s*(?<![а-яё])(?:а|ну|и|так|посчитай|посчитай-ка|сосчитай|подсчитай|вычисли|реши|сколько|будет|получится|равно|это|мне|скажи|пожалуйста|плиз|пож|давай|проверь|калькулятор|на|в)(?![а-яё])[\s,:!.-]*)+/i;

// хвост после примера: «2+2 равно сколько»
const TRAIL_WORDS =
  /(?:\s*(?<![а-яё])(?:равно|сколько|будет|получится|это|ответ|пожалуйста|плиз)(?![а-яё])\s*[?!.,]*)+$/i;

const FUNCS = {
  sqrt: (x) => {
    if (x < 0) throw new Error("корень из отрицательного числа");
    return Math.sqrt(x);
  },
  abs: (x) => Math.abs(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
};

// ---------- проценты ----------
function percentRules(s) {
  // «10% от 200» -> «(10/100*200)»
  s = s.replace(
    /(\d+(?:[.,]\d+)?)\s*(?:%|процент(?:а|ов)?)\s*(?:от|из)\s*(\d+(?:[.,]\d+)?)/gi,
    (m, a, b) => `(${a}/100*${b})`,
  );
  // «200 + 10%» -> «200 +(200*10/100)», так же с минусом
  s = s.replace(
    /(\d+(?:[.,]\d+)?)\s*([+\-])\s*(\d+(?:[.,]\d+)?)\s*%/g,
    (m, base, op, p) => `${base}${op}(${base}*${p}/100)`,
  );
  // оставшиеся проценты: «10%» -> «(10/100)»
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*%/g, "($1/100)");
  return s;
}

// ---------- подготовка выражения ----------
function prepare(text) {
  let s = String(text || "");
  s = s.replace(/[×✕х]/g, "*").replace(/÷/g, "/").replace(/[−–—]/g, "-");
  s = s.replace(/(?<=\d)\s*[xX]\s*(?=\d)/g, "*");
  s = s.replace(/[«»"'`]/g, "");
  s = s.trim();
  // служебные слова в начале: «посчитай», «сколько будет»
  s = s.replace(LEAD_WORDS, "");
  // числа словами: «два плюс два» -> «2 плюс 2»
  for (const [w, n] of Object.entries(NUM_WORDS)) {
    s = s.replace(new RegExp(`(?<![а-яё])${w}(?![а-яё])`, "gi"), ` ${n} `);
  }
  s = percentRules(s);
  for (const [re, to] of WORD_OPS) s = s.replace(re, to);
  s = s.replace(/[,](?=\d)/g, "."); // десятичная запятая
  s = s.replace(TRAIL_WORDS, "");
  s = s.replace(/[=?]+\s*$/, "").replace(/^\s*=\s*/, "");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

// запасной путь: вытащить из фразы кусок, который похож на пример
// («у меня всё плохо, посчитай 2+2» -> «2+2»)
function extractExpr(text) {
  const t = String(text || "")
    .replace(/[×✕х]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–—]/g, "-")
    .replace(/(?<=\d)\s*[xX]\s*(?=\d)/g, "*");
  let best = "";
  for (const chunk of t.split(/[^0-9+\-*/^().,\s%]+/)) {
    const s = chunk
      .replace(LEAD_WORDS, "")
      .replace(TRAIL_WORDS, "")
      .replace(/[=?]+\s*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!/\d/.test(s)) continue;
    if (!/[+\-*/^]/.test(s.replace(/^[-+]/, ""))) continue;
    if (s.length > best.length) best = s;
  }
  return best;
}

// ---------- токены и разбор ----------
function tokenize(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const num = Number(s.slice(i, j));
      if (!Number.isFinite(num)) throw new Error("не число: " + s.slice(i, j));
      out.push({ t: "num", v: num });
      i = j;
      continue;
    }
    if (/[a-z]/i.test(c)) {
      let j = i;
      while (j < s.length && /[a-z]/i.test(s[j])) j++;
      out.push({ t: "name", v: s.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if ("+-*/^()".includes(c)) {
      out.push({ t: c });
      i++;
      continue;
    }
    throw new Error("непонятный знак: " + c);
  }
  return out;
}

function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];

  function expr() {
    let v = term();
    while (peek() && (peek().t === "+" || peek().t === "-")) {
      const op = tokens[pos++].t;
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }

  function term() {
    let v = unary();
    while (peek() && (peek().t === "*" || peek().t === "/")) {
      const op = tokens[pos++].t;
      const r = unary();
      if (op === "*") v = v * r;
      else {
        if (r === 0) throw new Error("делить на ноль нельзя");
        v = v / r;
      }
    }
    return v;
  }

  function unary() {
    const p = peek();
    if (p && p.t === "-") {
      pos++;
      return -unary();
    }
    if (p && p.t === "+") {
      pos++;
      return unary();
    }
    return power();
  }

  function power() {
    const base = primary();
    if (peek() && peek().t === "^") {
      pos++;
      return Math.pow(base, unary());
    }
    return base;
  }

  function primary() {
    const p = peek();
    if (!p) throw new Error("выражение оборвалось");
    if (p.t === "num") {
      pos++;
      return p.v;
    }
    if (p.t === "(") {
      pos++;
      const v = expr();
      if (!peek() || peek().t !== ")") throw new Error("нет закрывающей скобки");
      pos++;
      return v;
    }
    if (p.t === "name") {
      pos++;
      const fn = FUNCS[p.v];
      if (!fn) throw new Error("неизвестное слово: " + p.v);
      if (peek() && peek().t === "(") {
        pos++;
        const arg = expr();
        if (!peek() || peek().t !== ")") throw new Error("нет закрывающей скобки");
        pos++;
        return fn(arg);
      }
      return fn(primary());
    }
    throw new Error("лишний знак: " + p.t);
  }

  const v = expr();
  if (pos < tokens.length) throw new Error("лишний знак: " + tokens[pos].t);
  return v;
}

// ---------- оформление ----------
function formatNum(v) {
  if (!Number.isFinite(v)) throw new Error("получилось не число");
  if (Math.abs(v) >= 1e15) return v.toExponential(6).replace(".", ",");
  const digits = Math.abs(v) < 1 ? 10 : 6;
  const rounded = Number(v.toFixed(digits));
  return rounded.toLocaleString("ru-RU", { maximumFractionDigits: digits }).replace(/\u00A0/g, " ");
}

function pretty(expr) {
  let s = expr
    .replace(/\s+/g, " ")
    .replace(/\*/g, " × ")
    .replace(/\//g, " ÷ ")
    .replace(/\+/g, " + ")
    .replace(/(?<=[\d)])-/g, " - ")
    .replace(/\^/g, " ^ ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\bsqrt\b/gi, "√")
    .replace(/(\d)\.(\d)/g, "$1,$2")
    .replace(/\s+/g, " ")
    .trim();
  // лишние внешние скобки: «(10 ÷ 100 × 200)» -> «10 ÷ 100 × 200»
  if (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let ok = true;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")") depth--;
      if (depth === 0 && i < s.length - 1) {
        ok = false;
        break;
      }
    }
    if (ok) s = s.slice(1, -1).trim();
  }
  return s;
}

// ---------- главное ----------
// Считает ли сообщение похожим на пример: цифра + знак действия.
function looksLikeMath(text) {
  const t = String(text || "").toLowerCase();
  const hasNum = /\d/.test(t) || Object.keys(NUM_WORDS).some((w) => t.includes(w));
  if (!hasNum) return false;
  const hasOp =
    /[+\-*/^×÷−%]/.test(t) ||
    /(?<=\d)\s*[хx]\s*(?=\d)/.test(t) ||
    /(плюс|минус|умнож|раздел|подел|делит|прибав|отнят|вычест|процент|в\s+квадрате|в\s+кубе|корень)/.test(t);
  if (!hasOp) return false;
  // не считаем время, даты и совсем не математические темы
  if (/^\s*\d{1,2}:\d{2}\s*$/.test(t)) return false;
  if (/^\s*\d{1,2}[./]\d{1,2}[./]\d{2,4}\s*$/.test(t)) return false;
  if (/(погод|курс|новост|анекдот|шутк|битко|монет|доллар|рубл|температур|пробк)/.test(t)) return false;
  return true;
}

// Возвращает готовый ответ вида «2932 - 2150 = 782» или "" (это не пример).
function solve(text) {
  const raw = String(text || "");
  if (!looksLikeMath(raw)) return "";
  let expr = prepare(raw);
  let value;
  let ok = false;
  const tryParse = (e) => {
    const rest = e.replace(/^[-+]/, "");
    if (!/[+\-*/^]/.test(rest) && !/[a-z]/i.test(rest)) return null;
    try {
      return parse(tokenize(e));
    } catch (err) {
      const msg = String((err && err.message) || "");
      if (/делить на ноль/.test(msg)) throw new Error("zero");
      return null;
    }
  };
  try {
    const v = expr ? tryParse(expr) : null;
    if (v !== null && v !== undefined) {
      value = v;
      ok = true;
    }
  } catch (e) {
    if (String(e.message) === "zero") return `${pretty(expr)}: делить на ноль нельзя`;
  }
  if (!ok) {
    expr = extractExpr(raw);
    if (!expr) return "";
    try {
      const v = tryParse(expr);
      if (v === null || v === undefined) return "";
      value = v;
    } catch (e) {
      if (String(e.message) === "zero") return `${pretty(expr)}: делить на ноль нельзя`;
      return "";
    }
  }
  let out;
  try {
    out = formatNum(value);
  } catch {
    return "";
  }
  return `${pretty(expr)} = ${out}`;
}

module.exports = { solve, looksLikeMath, prepare, formatNum, pretty };
