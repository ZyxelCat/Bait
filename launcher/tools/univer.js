// Офисные инструменты (Excel, Word, чтение таблиц) через univer-cli.
// Порт plugins/bite-tools/univer.ts на обычный Node внутри своего окна.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { config } = require("../config");

const OUT_DIR = config.outDir;
const WORK_DIR = config.workDir;

// Короткий ответ при кривых аргументах: один пример правильного вызова.
// Слабая 1.7b читает ответ инструмента целиком — длинные объяснения её путают.
const FIX_SHEET =
  "Нужны данные таблицы. Вызови ещё раз так: univer_sheet " +
  '{"name":"Таблица","headers":["Товар","Цена"],"rows":[["Хлеб","50"],["Сыр","300"]]} — данные бери из запроса пользователя.';
const FIX_DOC =
  "Нужен текст документа. Вызови ещё раз так: univer_doc " +
  '{"name":"Письмо","title":"Письмо","paragraphs":["Первый абзац","Второй абзац"]} — текст бери из запроса.';
const FIX_READ =
  "Нужен путь к файлу. Вызови ещё раз так: univer_read " +
  '{"file":"' + path.join(OUT_DIR, "Таблица.xlsx") + '"}';

// ---------- запуск univer-cli ----------
// Под Electron процесс node — это сам Bait.exe, ему нужен ELECTRON_RUN_AS_NODE.
function nodeEnv() {
  const env = { ...process.env };
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
  return env;
}

function univer(args) {
  return new Promise((resolve) => {
    if (!fs.existsSync(config.univerCli)) {
      return resolve({ code: -1, out: "", err: "Не найден univer-cli: " + config.univerCli });
    }
    let out = "";
    let err = "";
    let done = false;
    const p = spawn(process.execPath, [config.univerCli, ...args], {
      cwd: WORK_DIR,
      env: nodeEnv(),
      windowsHide: true,
    });
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, out: out.trim(), err: err.trim() });
    };
    const timer = setTimeout(() => {
      try {
        p.kill();
      } catch {}
      finish(-1);
    }, 240000);
    p.stdout.setEncoding("utf8");
    p.stderr.setEncoding("utf8");
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => {
      err += String(e && e.message ? e.message : e);
      finish(-1);
    });
    p.on("close", (code) => finish(code == null ? -1 : code));
  });
}

function json(run) {
  try {
    return JSON.parse(run.out);
  } catch {
    return null;
  }
}

// ---------- вспомогательное ----------
function colLetter(n) {
  let s = "";
  let i = n;
  while (i >= 0) {
    s = String.fromCharCode(65 + (i % 26)) + s;
    i = Math.floor(i / 26) - 1;
  }
  return s;
}

const RU_DATE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const NUM = /^[-+]?\d+(\.\d+)?$/;

function excelSerial(y, m, d) {
  return Math.round(Date.UTC(y, m - 1, d) / 86400000) + 25569;
}

function classify(v, allowFormula = false) {
  const s = String(v).trim();
  if (!s) return "empty";
  // защита от подстановки формул: «=...» из запроса/интернета пишем текстом
  if (allowFormula && s.startsWith("=")) return "formula";
  if (NUM.test(s)) return "num";
  if (RU_DATE.test(s) || ISO_DATE.test(s)) return "date";
  return "text";
}

function toDateSerial(v) {
  const s = String(v).trim();
  let m = RU_DATE.exec(s);
  if (m) return excelSerial(Number(m[3]), Number(m[2]), Number(m[1]));
  m = ISO_DATE.exec(s);
  if (m) return excelSerial(Number(m[1]), Number(m[2]), Number(m[3]));
  return 0;
}

function cellOf(v, kind, colKind) {
  if (kind === "empty") return { v: null, t: 2 };
  if (kind === "formula") return { f: String(v).trim() };
  if (kind === "num") {
    const n = Number(String(v).trim());
    if (colKind === "num") return { v: n, t: 2, s: { n: { pattern: "# ##0.##" } } };
    if (/^0\d+/.test(String(v).trim())) return { v: String(v).trim(), t: 4 };
    return { v: n, t: 2 };
  }
  if (kind === "date") {
    return { v: toDateSerial(v), t: 2, s: { n: { pattern: "yyyy-MM-dd" } } };
  }
  return { v: String(v).trim(), t: 1 };
}

function sanitize(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, " ").trim() || "таблица";
}

function splitRow(v) {
  const parts = String(v)
    .split(/\s*[|;\t]\s*|\s*,\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length ? parts : [String(v).trim()];
}

function toRows(v) {
  if (v === undefined || v === null) return [];
  if (typeof v === "string") {
    return v
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(splitRow);
  }
  if (Array.isArray(v)) {
    const out = [];
    for (const item of v) {
      if (Array.isArray(item)) out.push(item.map((x) => String(x).trim()));
      else if (item && typeof item === "object") out.push(Object.values(item).map((x) => String(x).trim()));
      else if (item !== undefined && item !== null && String(item).trim()) out.push(splitRow(String(item)));
    }
    return out;
  }
  return [splitRow(String(v))];
}

function toHeaders(v) {
  if (v === undefined || v === null) return [];
  if (typeof v === "string") return splitRow(v);
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return [String(v).trim()];
}

function pickArg(args, names) {
  for (const n of names) {
    const v = args ? args[n] : undefined;
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && !v.trim()) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    return v;
  }
  return undefined;
}

function cleanupWorkDir(days) {
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(WORK_DIR)) {
      const p = path.join(WORK_DIR, f);
      try {
        if (now - fs.statSync(p).mtimeMs > days * 86400000) fs.rmSync(p, { force: true });
      } catch {}
    }
  } catch {}
}

// ------------------------------- Excel -------------------------------

// ---------- куда сохранять файл ----------
// Пользователь часто говорит место: «сохрани на рабочий стол», «в загрузки»,
// «в папку Отчёты в документах», «в D:\Работа\письмо.docx». Разбираем это без модели.
function homeDirOf(ctx) {
  if (ctx && ctx.homeDir) return ctx.homeDir;
  try {
    return os.homedir();
  } catch {
    return process.env.USERPROFILE || "";
  }
}

function knownDir(kind, ctx) {
  const home = homeDirOf(ctx);
  if (kind === "desktop") {
    const d = (ctx && ctx.desktopDir) || path.join(home, "Desktop");
    if (fs.existsSync(d)) return d;
    const od = path.join(home, "OneDrive", "Desktop");
    if (fs.existsSync(od)) return od;
    return d;
  }
  const map = { downloads: "Downloads", documents: "Documents", music: "Music", pictures: "Pictures", videos: "Videos" };
  return path.join(home, map[kind] || kind);
}

// самый длинный существующий кусок пути — чтобы отрезать «... создай документ»
function existingPrefix(p) {
  let cur = String(p).replace(/["«»]/g, "").trim();
  while (cur.length > 2) {
    try {
      if (fs.existsSync(cur)) return cur;
    } catch {}
    const m = /[\s\\\/][^\s\\\/]*$/.exec(cur);
    if (!m || m.index < 2) break;
    cur = cur.slice(0, m.index).replace(/[\s\\\/]+$/, "");
  }
  return "";
}

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

// что названо в тексте: папка и (если назван) готовый файл
function targetFromText(text, ctx) {
  const s = String(text || "");
  const low = s.toLowerCase();

  // 1) полный путь вида C:\... или \\сервер\...
  const pm = /([A-Za-z]:[\\\/][^"«»\n\r]*|\\\\[^"«»\n\r]*)/.exec(s);
  if (pm) {
    const raw = pm[1].trim().replace(/[.,;:]+$/, "");
    const fm = /^(.*[\\\/])([^\\\/\s]+\.(docx|doc|pdf|xlsx|xls|csv|txt))\b/i.exec(raw);
    if (fm) {
      const dir = existingPrefix(fm[1]) || fm[1].replace(/[\\\/]+$/, "");
      return { dir, file: fm[2] };
    }
    const hit = existingPrefix(raw);
    if (hit) return { dir: hit };
    const clean = raw.replace(/\s+(создай|сделай|сохрани|положи|запиши|и)\b.*$/i, "").trim();
    return { dir: clean };
  }

  // 2) «в папку X на рабочем столе / в документах»
  const pf = /в\s+папк[уе]\s+["«]?([^"»\n]+)/i.exec(s);
  if (pf) {
    const name = pf[1]
      .replace(/\s+(на|в)\s.*$/i, "")
      .replace(/[.,;:]+$/, "")
      .trim();
    let base = homeDirOf(ctx);
    if (/рабоч[а-яё]*\s+стол|desktop/.test(low)) base = knownDir("desktop", ctx);
    else if (/документ|documents/.test(low)) base = knownDir("documents", ctx);
    else if (/загрузк|downloads?/.test(low)) base = knownDir("downloads", ctx);
    if (name) return { dir: path.join(base, name) };
    return { dir: base };
  }

  // 3) известные папки
  if (/(на|в)\s+(мой\s+)?(рабоч[а-яё]*\s+стол|desktop)/i.test(low)) return { dir: knownDir("desktop", ctx) };
  if (/(на|в)\s+(загрузк|downloads?)/i.test(low)) return { dir: knownDir("downloads", ctx) };
  if (/(в|на)\s+(мои\s+|моих\s+)?документ/i.test(low)) return { dir: knownDir("documents", ctx) };
  if (/на\s+(мой\s+)?рабочий\s+стол/i.test(low)) return { dir: knownDir("desktop", ctx) };

  return null;
}

// папка из аргумента инструмента (модель может передать путь или название)
function dirFromArg(raw, ctx) {
  const s = String(raw || "").trim().replace(/["«»]/g, "");
  if (!s) return "";
  if (/^[A-Za-z]:[\\\/]|^\\\\|^[\\\/]/.test(s)) {
    const t = targetFromText(s, ctx);
    return (t && t.dir) || s;
  }
  const low = s.toLowerCase();
  if (/рабоч[а-яё]*\s+стол|desktop/.test(low)) return knownDir("desktop", ctx);
  if (/загрузк|downloads?/.test(low)) return knownDir("downloads", ctx);
  if (/документ|documents/.test(low)) return knownDir("documents", ctx);
  return path.join(homeDirOf(ctx), s);
}

// итог: {dir, file} — dir всегда есть, file может быть пустым
function destination(args, ctx) {
  // сначала то, что пользователь прямо назвал в сообщении — это важнее догадок модели
  const t = targetFromText(ctx && ctx.saveText, ctx);
  if (t && t.dir) return { dir: ensureDir(t.dir) ? t.dir : OUT_DIR, file: t.file || "" };

  const raw = one(pickArg(args, ["savePath", "save_path", "saveDir", "save_dir", "savedir", "folder", "destination", "outputDir"]));
  if (raw) {
    const a = targetFromText(String(raw), ctx);
    if (a && a.dir) return { dir: ensureDir(a.dir) ? a.dir : OUT_DIR, file: a.file || "" };
    const d = dirFromArg(raw, ctx);
    // путь из аргумента принимаем, только если это не домашняя папка целиком
    if (d && path.resolve(d) !== path.resolve(homeDirOf(ctx))) {
      return { dir: ensureDir(d) ? d : OUT_DIR, file: "" };
    }
  }
  return { dir: OUT_DIR, file: "" };
}

async function sheet(args, ctx) {
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.mkdirSync(WORK_DIR, { recursive: true });
  } catch (e) {
    return `Не удалось создать папки для файлов: ${String(e)}`;
  }

  cleanupWorkDir(14);

  let headersOrig = toHeaders(pickArg(args, ["headers", "header", "columns", "column", "titles", "fields"]));
  const rows = toRows(pickArg(args, ["rows", "row", "data", "values", "items", "lines", "content", "body"]));
  if (rows.length === 0) return FIX_SHEET;
  let headers = headersOrig;
  if (headers.length === 0) {
    const width = Math.max(...rows.map((r) => r.length));
    headers = Array.from({ length: width }, (_, i) => `Столбец ${i + 1}`);
  }

  const cols = Math.max(headers.length, ...rows.map((r) => r.length));

  const av = args && args.formulas !== undefined ? args.formulas : args && args.formula;
  const allowFormulas =
    av === true || av === 1 || String(av == null ? "" : av).toLowerCase() === "true" || String(av == null ? "" : av).toLowerCase() === "да";

  const colKind = [];
  for (let c = 0; c < cols; c++) {
    const kinds = rows.map((r) => classify(r[c] == null ? "" : r[c], allowFormulas)).filter((k) => k !== "empty");
    if (kinds.length === 0) colKind.push("text");
    else if (kinds.every((k) => k === "num")) colKind.push("num");
    else if (kinds.every((k) => k === "date")) colKind.push("date");
    else colKind.push("mixed");
  }

  const grid = [];
  grid.push(headers.map((h) => ({ v: String(h), t: 1 })));
  for (const r of rows) {
    const line = [];
    for (let c = 0; c < cols; c++) {
      const raw = r[c] == null ? "" : r[c];
      const kind = classify(raw, allowFormulas);
      const ck = colKind[c];
      if (kind === "num" && ck === "date") {
        line.push({ v: toDateSerial(raw), t: 2, s: { n: { pattern: "yyyy-MM-dd" } } });
      } else if (kind === "date" && ck === "num") {
        line.push({ v: String(raw).trim(), t: 1 });
      } else {
        line.push(cellOf(raw, kind, ck));
      }
    }
    grid.push(line);
  }

  const lastCol = colLetter(cols - 1);
  const lastRow = grid.length;
  const hasFormula = grid.some((line) => line.some((c) => c && typeof c.f === "string"));

  const code = `const sheet = workbook.getActiveSheet();
const calculated = ${hasFormula ? "api.getFormula().onCalculationResultApplied()" : "null"};
sheet.getRange("A1:${lastCol}${lastRow}").setValues(${JSON.stringify(grid)});
sheet.getRange("A1:${lastCol}1").setBackgroundColor("#4472C4");
sheet.getRange("A1:${lastCol}1").setFontColor("#FFFFFF");
sheet.getRange("A1:${lastCol}1").setFontWeight("bold");
${hasFormula ? "if (calculated) await calculated;" : ""}
return { lastRow: sheet.getLastRow(), lastColumn: sheet.getLastColumn() };
`;

  const base =
    sanitize(String(pickArg(args, ["name", "filename", "file", "file_name", "title"]) || ""))
      .replace(/\.(xlsx|xls|csv|pdf)$/i, "")
      .trim() || "таблица";
  const stamp = String(Date.now());
  const univerFile = `sheet-${stamp}.univer`;
  const scriptFile = `code-${stamp}.js`;
  const dest = destination(args || {}, ctx);
  const outDir = dest.dir;
  const fileName = dest.file
    ? sanitize(String(dest.file).replace(/\.(xlsx|xls|csv|pdf)$/i, "")) || "таблица"
    : base;
  const outXlsx = path.join(outDir, `${fileName}.xlsx`);

  fs.writeFileSync(path.join(WORK_DIR, scriptFile), code, "utf8");

  let r = await univer(["new", univerFile, "--json"]);
  if (r.code !== 0) return `Ошибка создания файла: ${r.err || r.out}`;

  r = await univer(["worktree", "add", univerFile, "--name", "sheet", "--json"]);
  const wt = json(r);
  if (!wt || !wt.worktreeId) return `Ошибка создания рабочей копии: ${r.err || r.out}`;

  r = await univer(["unit", "add", univerFile, "--worktree", wt.worktreeId, "--type", "sheet", "--name", "Лист1", "--json"]);
  const unit = json(r);
  if (!unit || !unit.unitId) return `Ошибка создания листа: ${r.err || r.out}`;

  r = await univer(["execute", univerFile, "--worktree", wt.worktreeId, "--unit", unit.unitId, "--script", scriptFile, "--json"]);
  if (r.code !== 0) return `Ошибка записи данных: ${r.err || r.out}`;

  r = await univer(["export", univerFile, outXlsx, "--worktree", wt.worktreeId, "--unit", unit.unitId, "--json"]);
  if (r.code !== 0) return `Ошибка сохранения xlsx: ${r.err || r.out}`;

  let pdfPath = "";
  if (args && args.pdf) {
    const outPdf = path.join(outDir, `${fileName}.pdf`);
    const rp = await univer(["print-pdf", univerFile, outPdf, "--worktree", wt.worktreeId, "--unit", unit.unitId, "--json"]);
    if (rp.code === 0) pdfPath = outPdf;
  }

  return [
    `Готово. Создан Excel-файл: ${outXlsx}`,
    pdfPath ? `PDF: ${pdfPath}` : "",
    `Строк данных: ${rows.length}, столбцов: ${cols}. Источник (рабочая копия): ${path.join(WORK_DIR, univerFile)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ------------------------------- Word -------------------------------

function one(v) {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

function toList(v) {
  if (v === undefined || v === null) return [];
  if (typeof v === "string") {
    return v
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  if (Array.isArray(v)) {
    const out = [];
    for (const item of v) {
      if (typeof item === "string") {
        const s = item.trim();
        if (s) out.push(s);
      } else if (item && typeof item === "object" && "text" in item) {
        const s = one(item.text);
        if (s) out.push(s);
      } else {
        const s = one(item);
        if (s) out.push(s);
      }
    }
    return out;
  }
  const s = one(v);
  return s ? [s] : [];
}

const ALIGN = { left: 1, center: 2, right: 3, justify: 4 };

async function doc(args, ctx) {
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.mkdirSync(WORK_DIR, { recursive: true });
  } catch (e) {
    return `Не удалось создать папки для файлов: ${String(e)}`;
  }

  cleanupWorkDir(14);

  const title = one(pickArg(args, ["title", "heading", "header", "name_title"]));
  const subtitle = one(pickArg(args, ["subtitle", "subheading", "sub"]));
  const paragraphs = toList(
    pickArg(args, [
      "paragraphs",
      "paragraph",
      "items",
      "item",
      "lines",
      "content",
      "body",
      "texts",
      "sections",
      "points",
      "list",
      "data",
    ]),
  );
  const bullets = toList(pickArg(args, ["bullets", "bullet", "list_items", "ul"]));
  const numbered = toList(pickArg(args, ["numbered", "numbers", "ol", "ordered"]));
  const align = ALIGN[String(pickArg(args, ["align", "alignment"]) || "left").toLowerCase()] || 1;
  const textArg = one(pickArg(args, ["text", "body_text", "plain_text", "message"]));
  if (textArg) paragraphs.unshift(textArg);

  if (!title && !subtitle && paragraphs.length === 0 && bullets.length === 0 && numbered.length === 0) {
    return FIX_DOC;
  }

  const code = `const ALIGN = { left: 1, center: 2, right: 3, justify: 4 };
const add = (text, style) => {
  const p = doc.appendParagraph(String(text));
  if (style && Object.keys(style).length) p.setStyle(style);
  return p;
};
${title ? `add(${JSON.stringify(title)}, { textStyle: { bl: 1, fs: 18 }, horizontalAlign: 2 });` : ""}
${subtitle ? `add(${JSON.stringify(subtitle)}, { textStyle: { bl: 1, fs: 14 }, horizontalAlign: 2 });` : ""}
${JSON.stringify(paragraphs)}.forEach((t) => add(t, { horizontalAlign: ${align} }));
${JSON.stringify(bullets)}.forEach((t) => { const p = add(t); doc.setBullet(p); });
${JSON.stringify(numbered)}.forEach((t) => { const p = add(t); doc.setOrderedList(p); });
const first = doc.getParagraphs()[0];
if (first && !first.getText()) first.remove();
return { paragraphs: doc.getParagraphs().length, texts: doc.getParagraphs().map((p) => p.getText()) };
`;

  const base =
    sanitize(one(pickArg(args, ["name", "filename", "file", "file_name", "path"])))
      .replace(/\.(docx|doc|pdf)$/i, "")
      .trim() || "Документ";
  const stamp = String(Date.now());
  const univerFile = `doc-${stamp}.univer`;
  const scriptFile = `doc-code-${stamp}.js`;
  const dest = destination(args || {}, ctx);
  const outDir = dest.dir;
  const fileName = dest.file
    ? sanitize(String(dest.file).replace(/\.(docx|doc|pdf)$/i, "")) || "Документ"
    : base;
  const outDocx = path.join(outDir, `${fileName}.docx`);

  fs.writeFileSync(path.join(WORK_DIR, scriptFile), code, "utf8");

  let r = await univer(["new", univerFile, "--json"]);
  if (r.code !== 0) return `Ошибка создания файла: ${r.err || r.out}`;

  r = await univer(["worktree", "add", univerFile, "--name", "doc", "--json"]);
  const wt = json(r);
  if (!wt || !wt.worktreeId) return `Ошибка создания рабочей копии: ${r.err || r.out}`;

  r = await univer(["unit", "add", univerFile, "--worktree", wt.worktreeId, "--type", "doc", "--name", base, "--json"]);
  const unit = json(r);
  if (!unit || !unit.unitId) return `Ошибка создания документа: ${r.err || r.out}`;

  r = await univer(["execute", univerFile, "--worktree", wt.worktreeId, "--unit", unit.unitId, "--script", scriptFile, "--json"]);
  if (r.code !== 0) return `Ошибка записи текста: ${r.err || r.out}`;

  r = await univer(["export", univerFile, outDocx, "--worktree", wt.worktreeId, "--unit", unit.unitId, "--json"]);
  if (r.code !== 0) return `Ошибка сохранения docx: ${r.err || r.out}`;

  let pdfPath = "";
  if (args && args.pdf) {
    const outPdf = path.join(outDir, `${fileName}.pdf`);
    const rp = await univer(["print-pdf", univerFile, outPdf, "--worktree", wt.worktreeId, "--unit", unit.unitId, "--json"]);
    if (rp.code === 0) pdfPath = outPdf;
  }

  const total = paragraphs.length + bullets.length + numbered.length + (title ? 1 : 0) + (subtitle ? 1 : 0);
  return [
    `Готово. Создан Word-документ: ${outDocx}`,
    pdfPath ? `PDF: ${pdfPath}` : "",
    `Блоков текста: ${total}. Источник (рабочая копия): ${path.join(WORK_DIR, univerFile)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ------------------------------- чтение -------------------------------

const COL_CAP = 100;

function cleanupOldReads() {
  try {
    for (const name of fs.readdirSync(WORK_DIR)) {
      if (!/^read-.*\.univer$/i.test(name)) continue;
      try {
        fs.rmSync(path.join(WORK_DIR, name), { force: true });
      } catch {}
    }
  } catch {}
}

function colToNum(letters) {
  let n = 0;
  for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function numToCol(n) {
  let s = "";
  let v = n;
  while (v > 0) {
    const r = (v - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    v = Math.floor((v - 1) / 26);
  }
  return s || "A";
}

function usedBounds(ranges) {
  const list = Array.isArray(ranges) ? ranges.map((x) => String(x)) : [];
  let maxCol = 0;
  let maxRow = 0;
  for (const item of list) {
    const re = /([A-Z]{1,3})(\d+)(?::([A-Z]{1,3})(\d+))?/g;
    let m;
    while ((m = re.exec(item)) !== null) {
      const c1 = colToNum(m[1]);
      const r1 = Number(m[2]);
      const c2 = m[3] ? colToNum(m[3]) : c1;
      const r2 = m[4] ? Number(m[4]) : r1;
      maxCol = Math.max(maxCol, c1, c2);
      maxRow = Math.max(maxRow, r1, r2);
    }
  }
  return { maxCol, maxRow };
}

function preferDisplay(display, raw) {
  const d = String(display).trim();
  if (!d) return false;
  if (/[^\d\s.,-]/.test(d)) return true;
  const dn = parseFloat(d.replace(/\s/g, "").replace(/,/g, "."));
  const rn = Number(String(raw).replace(",", "."));
  if (!isFinite(dn) || !isFinite(rn)) return true;
  return dn !== rn;
}

function cellText(cell, display, wantFormula) {
  const disp = display === undefined || display === null ? "" : String(display);
  let text = "";
  if (!cell || cell.v === undefined || cell.v === null || cell.v === "") {
    text = disp.trim();
  } else {
    const raw = String(cell.v).trim();
    text = preferDisplay(disp, cell.v) ? disp.trim() : raw;
  }
  if (wantFormula && cell && typeof cell.f === "string" && cell.f.trim()) {
    const f = cell.f.trim();
    text = (text ? text + " " : "") + "[" + (f.startsWith("=") ? f : "=" + f) + "]";
  }
  return text;
}

function pickSheets(all, want) {
  const raw = String(want == null ? "" : want).trim();
  if (!raw) return { chosen: all.slice(0, 1) };
  const low = raw.toLowerCase();
  if (low === "all" || low === "все" || low === "всё" || low === "*") return { chosen: all };
  if (/^\d+$/.test(raw)) {
    const idx = Number(raw) - 1;
    if (idx >= 0 && idx < all.length) return { chosen: [all[idx]] };
    return { chosen: [], unknown: raw };
  }
  const exact = all.filter((s) => s.name.toLowerCase() === low);
  if (exact.length) return { chosen: exact };
  const partial = all.filter((s) => s.name.toLowerCase().includes(low));
  if (partial.length) return { chosen: partial };
  return { chosen: [], unknown: raw };
}

async function read(args) {
  const src = String((args && args.file) || "").trim();
  if (!src) return FIX_READ;
  if (!fs.existsSync(src)) return `Файл не найден: ${src}\nПапка готовых файлов: ${OUT_DIR}`;

  try {
    fs.mkdirSync(WORK_DIR, { recursive: true });
  } catch (e) {
    return `Не удалось создать рабочую папку: ${String(e)}`;
  }

  const maxRows = Math.max(1, Math.min(5000, Math.floor(Number(args.maxRows) || 50)));
  const wantFormula = args.formulas === true;

  cleanupOldReads();

  const target = `read-${Date.now()}.univer`;
  const done = (text) => {
    try {
      fs.rmSync(path.join(WORK_DIR, target), { force: true });
    } catch {}
    return text;
  };

  const imp = await univer(["import", target, "--file", src, "--json"]);
  const imported = json(imp);
  if (!imported || !imported.unitId) return done(`Не удалось прочитать файл: ${imp.err || imp.out}`);
  const unitId = imported.unitId;

  const wsRun = await univer(["inspect", "workbook", target, "--unit", unitId, "--trunk", "--json"]);
  const wsParsed = json(wsRun);
  const sheets = wsParsed && Array.isArray(wsParsed.worksheets) ? wsParsed.worksheets : [];
  if (!sheets.length) return done(`Не удалось прочитать содержимое: ${wsRun.err || wsRun.out}`);

  const picked = pickSheets(sheets, args.sheet);
  if (!picked.chosen.length) {
    const names = sheets.map((s, i) => `${i + 1}. ${s.name}`).join(", ");
    return done(`Лист «${picked.unknown || args.sheet}» не найден. В файле листы: ${names}`);
  }

  const sheetNames = sheets.map((s) => s.name).join(", ");
  const multi = sheets.length > 1;
  const blocks = [];
  let totalLines = 0;
  let empty = 0;

  for (const sheet of picked.chosen) {
    const bounds = usedBounds(sheet.valueUsedRanges);
    const hasData = bounds.maxCol > 0 && bounds.maxRow > 0;
    if (!hasData) {
      empty++;
      continue;
    }
    const lastCol = Math.min(bounds.maxCol, COL_CAP);
    const lastRow = bounds.maxRow;
    const rowsToRead = Math.max(1, Math.min(lastRow, maxRows));
    const range = `A1:${numToCol(lastCol)}${rowsToRead}`;
    const wsIndex = sheets.indexOf(sheet) + 1;

    const r = await univer(["inspect", "range", range, target, "--worksheet", `index:${wsIndex}`, "--unit", unitId, "--trunk", "--json"]);
    const parsed = json(r);
    const ranges = parsed ? parsed.ranges : null;
    if (!ranges || !ranges.length) {
      blocks.push(`Лист: ${sheet.name}\nНе удалось прочитать: ${r.err || r.out}`);
      continue;
    }

    const first = ranges[0];
    const cellData = Array.isArray(first.cellData) ? first.cellData : [];
    const display = Array.isArray(first.displayValues) ? first.displayValues : [];

    const lines = [];
    const height = Math.max(cellData.length, display.length);
    for (let i = 0; i < height && lines.length < rowsToRead; i++) {
      const rowCells = cellData[i] || [];
      const rowDisp = display[i] || [];
      const width = Math.max(rowCells.length, rowDisp.length);
      const cells = [];
      for (let j = 0; j < width; j++) cells.push(cellText(rowCells[j], rowDisp[j], wantFormula));
      while (cells.length && cells[cells.length - 1] === "") cells.pop();
      if (!cells.length) continue;
      lines.push(cells.join(" | "));
    }

    if (!lines.length) {
      empty++;
      continue;
    }
    totalLines += lines.length;

    const notes = [];
    if (hasData && bounds.maxRow > rowsToRead) notes.push(`всего строк с данными: ${bounds.maxRow}`);
    if (hasData && bounds.maxCol > COL_CAP) notes.push(`столбцов больше ${COL_CAP}, показаны первые ${COL_CAP}`);
    if (sheet.formulaUsedRanges && sheet.formulaUsedRanges.length && !wantFormula) {
      notes.push("в листе есть формулы (formulas=true, чтобы увидеть)");
    }

    const head =
      `Лист: ${sheet.name}` +
      (multi ? ` (${sheets.indexOf(sheet) + 1} из ${sheets.length})` : "") +
      (notes.length ? ` — ${notes.join("; ")}` : "");
    blocks.push(`${head}\n\n${lines.join("\n")}`);
  }

  if (!blocks.length) return done("Файл пустой или без данных.");

  const header =
    `Файл: ${src}\n` +
    (multi && picked.chosen.length === 1 ? `Листы в файле: ${sheetNames}\n` : "") +
    `Листов прочитано: ${picked.chosen.length}${empty ? ` (пустых: ${empty})` : ""}\n` +
    `Строк прочитано: ${totalLines}`;

  return done(`${header}\n\n${blocks.join("\n\n")}`);
}

// ---------- инструменты для агента ----------
const TOOLS = [
  {
    name: "univer_sheet",
    description:
      "Создать Excel-файл (xlsx) с таблицей: заголовки и строки данных. Работает локально через univer-cli. Возвращает путь к файлу.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Имя файла без расширения, например: Расходы за октябрь" },
        headers: { type: "array", items: { type: "string" }, description: 'Заголовки столбцов: ["Товар","Цена"]' },
        rows: { type: "array", items: { type: "array", items: { type: "string" } }, description: "Строки данных" },
        pdf: { type: "boolean", description: "Только если пользователь прямо просит PDF (обычно не нужно)" },
        savePath: { type: "string", description: "Куда сохранить: путь к папке или «рабочий стол», «загрузки», «документы». Передавай, если пользователь назвал место" },
        formulas: { type: "boolean", description: "Разрешить формулы (значение с «=» станет формулой). По умолчанию нет" },
      },
      additionalProperties: false,
    },
    run: (args, ctx) => sheet(args || {}, ctx),
  },
  {
    name: "univer_doc",
    description:
      "Создать Word-документ (docx): заголовок, абзацы, маркированный и нумерованный списки. Возвращает путь к файлу.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Имя файла без расширения, например: Заявление" },
        title: { type: "string", description: "Заголовок документа (крупный, жирный, по центру)" },
        subtitle: { type: "string", description: "Подзаголовок (жирный, по центру)" },
        text: { type: "string", description: "Простой текст документа одной строкой" },
        paragraphs: { type: "array", items: { type: "string" }, description: "Обычные абзацы текста" },
        bullets: { type: "array", items: { type: "string" }, description: "Пункты маркированного списка" },
        numbered: { type: "array", items: { type: "string" }, description: "Пункты нумерованного списка" },
        align: { type: "string", description: "left, center, right или justify (по умолчанию left)" },
        pdf: { type: "boolean", description: "Только если пользователь прямо просит PDF (обычно не нужно)" },
        savePath: { type: "string", description: "Куда сохранить: путь к папке или «рабочий стол», «загрузки», «документы». Передавай, если пользователь назвал место" },
      },
      additionalProperties: false,
    },
    run: (args, ctx) => doc(args || {}, ctx),
  },
  {
    name: "univer_read",
    description: "Прочитать таблицу из файла xlsx/xls/csv: заголовки и строки данных текстом. Работает локально.",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Полный путь к файлу .xlsx, .xls, .csv или .tsv" },
        maxRows: { type: "number", description: "Сколько строк прочитать (по умолчанию 50)" },
        sheet: { type: "string", description: "Лист: имя, номер с 1 или 'all' (все листы)" },
        formulas: { type: "boolean", description: "Показывать формулы рядом со значениями" },
      },
      required: ["file"],
      additionalProperties: false,
    },
    run: (args) => read(args || {}),
  },
];

module.exports = { TOOLS, sheet, doc, read, FIX_SHEET, FIX_DOC, FIX_READ, OUT_DIR, targetFromText, destination };
