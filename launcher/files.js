// files.js — работа с вложенными документами: Word (.docx), Excel (.xlsx), PDF.
// Всё локально, без интернета. Библиотеки лежат в launcher/vendor (jszip, xlsx, pdf-lib).
const fs = require("fs");
const path = require("path");
const JSZip = require("./vendor/jszip.min.js");
const XLSX = require("./vendor/xlsx.full.min.js");
const { PDFDocument } = require("./vendor/pdf-lib.min.js");

// ---------- общее ----------
function kindOf(file) {
  const ext = path.extname(String(file || "")).toLowerCase();
  if (ext === ".docx") return "docx";
  if (ext === ".doc") return "doc";
  if (ext === ".xlsx" || ext === ".xlsm") return "xlsx";
  if (ext === ".xls") return "xls";
  if (ext === ".pdf") return "pdf";
  if (ext === ".csv" || ext === ".tsv" || ext === ".txt") return "text";
  return "";
}

const EXT_NAMES = {
  docx: "документ Word",
  doc: "старый документ Word",
  xlsx: "таблица Excel",
  xls: "старая таблица Excel",
  pdf: "PDF",
  text: "текстовый файл",
};

function kindName(kind) {
  return EXT_NAMES[kind] || "файл";
}

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function unesc(s) {
  return String(s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function outNameFor(file) {
  const dir = path.dirname(file);
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  return path.join(dir, base + " (изменённый)" + ext);
}

function outNameIn(dir, file) {
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  let name = base + " (изменённый)" + ext;
  let n = 1;
  while (fs.existsSync(path.join(dir, name))) {
    name = base + " (изменённый " + n + ")" + ext;
    n++;
  }
  return path.join(dir, name);
}

// ---------- DOCX ----------
const PARA_RE = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const TEXT_RE = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;

function paraText(p) {
  let out = "";
  TEXT_RE.lastIndex = 0;
  let m;
  while ((m = TEXT_RE.exec(p))) out += unesc(m[1]);
  return out;
}

// заменить весь текст абзаца, оставив первый run (стиль абзаца сохраняется)
function rebuildPara(p, newText) {
  let first = true;
  return p.replace(TEXT_RE, (whole, inner) => {
    if (first) {
      first = false;
      const open = whole.slice(0, whole.indexOf(">") + 1);
      const space = /xml:space=/.test(open) ? "" : ' xml:space="preserve"';
      const tag = open.replace(/^<w:t\b/, "<w:t" + space).replace(/\s+>/, ">");
      return tag + esc(newText) + "</w:t>";
    }
    return "";
  });
}

async function docxLoad(buf) {
  const zip = await JSZip.loadAsync(buf);
  const f = zip.file("word/document.xml");
  if (!f) throw new Error("внутри файла нет word/document.xml — это не документ Word");
  return { zip, xml: await f.async("string") };
}

function docxParas(xml) {
  PARA_RE.lastIndex = 0;
  const list = [];
  let m;
  while ((m = PARA_RE.exec(xml))) {
    const text = paraText(m[0]);
    if (text.trim()) list.push({ start: m.index, end: m.index + m[0].length, xml: m[0], text });
  }
  return list;
}

function docxText(xml) {
  return docxParas(xml).map((p) => p.text).join("\n");
}

// заменить фразу по всему документу (в абзацах, где она встречается)
function countOcc(s, find, ci) {
  if (!find) return 0;
  if (!ci) return s.split(find).length - 1;
  const low = s.toLowerCase();
  const f = find.toLowerCase();
  let n = 0;
  let i = 0;
  while (true) {
    const j = low.indexOf(f, i);
    if (j === -1) break;
    n++;
    i = j + (f.length || 1);
  }
  return n;
}

// сохранить регистр найденного фрагмента в замене: «Байт» + «паркет» → «Паркет»
function matchCase(src, repl) {
  if (!src || !repl) return repl;
  const s0 = src[0];
  const up = s0.toUpperCase();
  const low = s0.toLowerCase();
  if (up !== low) {
    if (src.length > 1 && src === src.toUpperCase()) return repl.toUpperCase();
    if (s0 === up) return repl[0].toUpperCase() + repl.slice(1);
  }
  return repl;
}

function replaceAllStr(s, find, repl, ci) {
  if (!ci) return s.split(find).join(repl);
  const low = s.toLowerCase();
  const f = find.toLowerCase();
  let out = "";
  let i = 0;
  while (true) {
    const j = low.indexOf(f, i);
    if (j === -1) {
      out += s.slice(i);
      break;
    }
    out += s.slice(i, j) + matchCase(s.slice(j, j + f.length), repl);
    i = j + (f.length || 1);
  }
  return out;
}

function replaceOnceStr(s, find, repl, ci) {
  if (!ci) return s.replace(find, repl);
  const low = s.toLowerCase();
  const f = find.toLowerCase();
  const j = low.indexOf(f);
  if (j === -1) return s;
  return s.slice(0, j) + matchCase(s.slice(j, j + f.length), repl) + s.slice(j + (f.length || 1));
}

function docxReplace(xml, find, repl, all, ci) {
  let count = 0;
  PARA_RE.lastIndex = 0;
  let next = xml.replace(PARA_RE, (whole) => {
    const text = paraText(whole);
    if (!countOcc(text, find, ci)) return whole;

    // сначала пробуем заменить внутри отдельных runs — так сохраняется форматирование
    let touched = 0;
    let inner = whole.replace(TEXT_RE, (t, val) => {
      const s = unesc(val);
      const n = countOcc(s, find, ci);
      if (!n) return t;
      const open = t.slice(0, t.indexOf(">") + 1);
      const newText = all ? replaceAllStr(s, find, repl, ci) : replaceOnceStr(s, find, repl, ci);
      if (newText === s) return t;
      touched += all ? n : 1;
      return open + esc(newText) + "</w:t>";
    });
    if (touched) {
      count += touched;
      return inner;
    }

    // фраза разбита на несколько runs — собираем абзац заново
    const hit = all ? countOcc(text, find, ci) : 1;
    const replaced = all ? replaceAllStr(text, find, repl, ci) : replaceOnceStr(text, find, repl, ci);
    count += hit;
    return rebuildPara(whole, replaced);
  });

  // после удаления фразы убираем лишние пробелы перед знаками — «Байт ,» → «Байт,»
  if (count && repl === "") {
    next = next.replace(/(<w:t\b[^>]*>)([\s\S]*?)<\/w:t>/g, (whole, open, body) => {
      const s = unesc(body);
      const t = s.replace(/[ \t]+([,.;:!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
      if (t === s) return whole;
      return open + esc(t) + "</w:t>";
    });
  }
  return { xml: next, count };
}

function docxDeletePara(xml, find) {
  let count = 0;
  PARA_RE.lastIndex = 0;
  const next = xml.replace(PARA_RE, (whole) => {
    if (!paraText(whole).includes(find)) return whole;
    count++;
    return "";
  });
  return { xml: next, count };
}

async function docxSave(zip, xml, outPath) {
  zip.file("word/document.xml", xml);
  const data = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(outPath, data);
}

async function docxInfo(file) {
  const { xml } = await docxLoad(fs.readFileSync(file));
  const list = docxParas(xml);
  const words = list.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
  const head = list.slice(0, 8).map((p) => p.text).join("\n");
  return { text: "Абзацев: " + list.length + ", слов: " + words + ".\n\n" + head };
}

// ---------- XLSX (правка XML, чтобы не терять оформление) ----------
async function xlsxSheets(zip) {
  const wb = await zip.file("xl/workbook.xml").async("string");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  const rels = relsFile ? await relsFile.async("string") : "";
  const relMap = {};
  let m;
  const rre = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*>/g;
  while ((m = rre.exec(rels))) relMap[m[1]] = m[2].replace(/^\//, "").replace(/^xl\//, "");
  const sheets = [];
  const sre = /<sheet\b[^>]*name="([^"]+)"[^>]*?r:id="([^"]+)"[^>]*>/g;
  while ((m = sre.exec(wb))) {
    const target = relMap[m[2]] || "";
    if (!target) continue;
    sheets.push({ name: unesc(m[1]), file: "xl/" + target.replace(/^\/?xl\//, "") });
  }
  return sheets;
}

function colToNum(col) {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function numToCol(n) {
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellOpen(cell) {
  return new RegExp('<c\\b[^>]*\\br="' + cell + '"(?=[\\s/>])[^>]*?(?:/>|>[\\s\\S]*?<\\/c>)');
}

// записать значение в ячейку выбранного листа: число, текст или формула
async function xlsxSetCell(file, outPath, sheetName, cell, value) {
  const buf = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(buf);
  const sheets = await xlsxSheets(zip);
  const sheet = sheets.find((s) => s.name === sheetName) || sheets[0];
  if (!sheet) throw new Error("в книге нет листов");
  let xml = await zip.file(sheet.file).async("string");

  const m = xml.match(cellOpen(cell));
  const oldAttrs = m ? (m[0].match(/<c\b([^>]*?)(?:\/>|>)/) || [])[1] || "" : "";
  const style = (oldAttrs.match(/\bs="(\d+)"/) || [])[1];
  const keep = style ? ' s="' + style + '"' : "";

  let cellXml;
  const v = String(value);
  if (v.startsWith("=")) {
    cellXml = '<c r="' + cell + '"' + keep + "><f>" + esc(v.slice(1)) + "</f><v>0</v></c>";
  } else if (/^-?\d+(?:[.,]\d+)?$/.test(v)) {
    cellXml = '<c r="' + cell + '"' + keep + "><v>" + v.replace(",", ".") + "</v></c>";
  } else {
    cellXml = '<c r="' + cell + '"' + keep + ' t="inlineStr"><is><t xml:space="preserve">' + esc(v) + "</t></is></c>";
  }

  if (m) {
    xml = xml.replace(m[0], cellXml);
  } else {
    // вставляем ячейку в нужную строку (или создаём строку)
    const rowNum = cell.replace(/\D/g, "");
    const rowRe = new RegExp('<row\\b[^>]*\\br="' + rowNum + '"(?=[\\s/>])[^>]*?(\\/>|>[\\s\\S]*?<\\/row>)');
    const rm = xml.match(rowRe);
    const colNum = colToNum(cell.replace(/\d/g, ""));
    if (rm) {
      const inner = rm[0].endsWith("/>") ? "" : rm[0].slice(rm[0].indexOf(">") + 1, -"</row>".length);
      const cells = inner.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [];
      let before = "";
      let after = "";
      for (const c of cells) {
        const r = (c.match(/\br="([A-Z]+)\d+"/) || [])[1];
        if (r && colToNum(r) < colNum) before += c;
        else after += c;
      }
      const open = rm[0].endsWith("/>") ? rm[0].slice(0, -2) + ">" : rm[0].slice(0, rm[0].indexOf(">") + 1);
      xml = xml.replace(rm[0], open + before + cellXml + after + "</row>");
    } else {
      const rows = xml.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) || [];
      let insertAt = xml.lastIndexOf("</sheetData>");
      let prevEnd = -1;
      for (const r of rows) {
        const rn = +(r.match(/\br="(\d+)"/) || [])[1];
        if (rn && rn < +rowNum) prevEnd = xml.indexOf(r) + r.length;
      }
      if (prevEnd > 0) insertAt = prevEnd;
      const rowXml = '<row r="' + rowNum + '">' + cellXml + "</row>";
      xml = xml.slice(0, insertAt) + rowXml + xml.slice(insertAt);
    }
  }
  // заставляем Excel пересчитать формулы при открытии
  if (!/<calcPr\b/.test(xml)) {
    const wbFile = zip.file("xl/workbook.xml");
    if (wbFile) {
      let wb = await wbFile.async("string");
      wb = wb.replace("</workbook>", '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
      zip.file("xl/workbook.xml", wb);
    }
  }
  zip.file(sheet.file, xml);
  const data = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(outPath, data);
  return { sheet: sheet.name, cell };
}

// заменить текст во всех строках книги (sharedStrings)
async function xlsxReplaceText(file, outPath, find, repl, ci) {
  const buf = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files);
  let count = 0;
  for (const n of names) {
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(n)) continue;
    let xml = await zip.file(n).async("string");
    const before = xml;
    if (n.startsWith("xl/sharedStrings")) {
      xml = xml.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, (whole, inner) => {
        const text = unesc(inner);
        const cnt = countOcc(text, find, ci);
        if (!cnt) return whole;
        count += cnt;
        const open = whole.slice(0, whole.indexOf(">") + 1);
        return open + esc(replaceAllStr(text, find, repl, ci)) + "</t>";
      });
    } else {
      xml = xml.replace(/<is>([\s\S]*?)<\/is>/g, (seg) =>
        seg.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, (whole, inner) => {
          const text = unesc(inner);
          const cnt = countOcc(text, find, ci);
          if (!cnt) return whole;
          count += cnt;
          const open = whole.slice(0, whole.indexOf(">") + 1);
          return open + esc(replaceAllStr(text, find, repl, ci)) + "</t>";
        })
      );
      // строковые значения прямо в ячейке: <c t="str"><v>текст</v></c>
      xml = xml.replace(/<c\b[^>]*\bt="str"[^>]*>[\s\S]*?<\/c>/g, (cell) =>
        cell.replace(/<v>([\s\S]*?)<\/v>/g, (whole, inner) => {
          const text = unesc(inner);
          const cnt = countOcc(text, find, ci);
          if (!cnt) return whole;
          count += cnt;
          return "<v>" + esc(replaceAllStr(text, find, repl, ci)) + "</v>";
        })
      );
    }
    if (xml !== before) zip.file(n, xml);
  }
  if (!count) return { count: 0 };
  const data = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(outPath, data);
  return { count };
}

async function xlsxInfo(file) {
  const wb = XLSX.read(fs.readFileSync(file), { cellFormula: true });
  const lines = ["Листы: " + wb.SheetNames.join(", ") + "."];
  for (const name of wb.SheetNames.slice(0, 3)) {
    const ws = wb.Sheets[name];
    const ref = ws["!ref"] || "A1";
    lines.push("\n" + name + " (" + ref + "):");
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" }).slice(0, 5);
    for (const r of rows) {
      const t = r.filter((x) => String(x).trim() !== "").slice(0, 6).join(" | ");
      if (t) lines.push("  " + t);
    }
  }
  return { text: lines.join("\n") };
}

// ---------- PDF ----------
function parsePages(text, count) {
  const t = String(text || "").toLowerCase();
  const res = new Set();
  const words = {
    первой: 1, первую: 1, первый: 1, первая: 1,
    второй: 2, вторую: 2, второй2: 2, вторую2: 2,
    третьей: 3, третью: 3, третья: 3,
    четвертой: 4, четвертую: 4, четвертая: 4, четвёртой: 4, четвёртую: 4,
    пятой: 5, пятую: 5, пятая: 5,
    шестой: 6, шестую: 6, шестая: 6,
    седьмой: 7, седьмую: 7, седьмая: 7,
    восьмой: 8, восьмую: 8, восьмая: 8,
    девятой: 9, девятую: 9, девятая: 9,
    десятой: 10, десятую: 10, десятая: 10,
  };
  if (/последн/.test(t)) res.add(count);
  if (/предпоследн/.test(t)) res.add(count - 1);
  if (/перв(ой|ую|ый|ая)/.test(t) && !/перв(ые|ых)/.test(t)) res.add(1);
  for (const [w, n] of Object.entries(words)) if (t.includes(w)) res.add(n);

  // диапазоны: 2-3, 2–3, с 2 по 4, 2 и 3, 2,3
  let m;
  const rangeRe = /(\d+)\s*(?:-|–|—|\.\.\.|по)\s*(\d+)/g;
  while ((m = rangeRe.exec(t))) {
    const a = +m[1];
    const b = +m[2];
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) res.add(i);
  }
  const listRe = /\d+(?:\s*(?:,|и)\s*\d+)+/g;
  while ((m = listRe.exec(t))) {
    for (const n of m[0].match(/\d+/g)) res.add(+n);
  }
  const singleRe = /страниц[а-я]*\s*(?:номер\s*)?(\d+)(?![\d\s]*(?:-|–|по))/g;
  while ((m = singleRe.exec(t))) res.add(+m[1]);

  return [...res].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
}

async function pdfInfo(file) {
  const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
  return { pages: doc.getPageCount(), text: "Страниц в PDF: " + doc.getPageCount() + "." };
}

async function pdfDelete(file, outPath, pages) {
  const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
  const count = doc.getPageCount();
  const drop = new Set(pages);
  const keep = [];
  for (let i = 0; i < count; i++) if (!drop.has(i + 1)) keep.push(i);
  if (!keep.length) throw new Error("нельзя удалить все страницы — их " + count);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, keep);
  copied.forEach((p) => out.addPage(p));
  fs.writeFileSync(outPath, await out.save());
  return { removed: count - keep.length, left: keep.length };
}

async function pdfKeep(file, outPath, pages) {
  const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
  const count = doc.getPageCount();
  const want = pages.filter((n) => n >= 1 && n <= count).map((n) => n - 1);
  if (!want.length) throw new Error("не нашёл таких страниц, всего их " + count);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, want);
  copied.forEach((p) => out.addPage(p));
  fs.writeFileSync(outPath, await out.save());
  return { left: want.length, removed: count - want.length };
}

async function pdfMerge(files, outPath) {
  const out = await PDFDocument.create();
  let total = 0;
  for (const f of files) {
    const src = await PDFDocument.load(fs.readFileSync(f), { ignoreEncryption: true });
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
    total += copied.length;
  }
  fs.writeFileSync(outPath, await out.save());
  return { pages: total };
}

// ---------- CSV / TXT ----------
function textReplace(file, outPath, find, repl, all, ci) {
  const src = fs.readFileSync(file, "utf8");
  const count = all ? countOcc(src, find, ci) : countOcc(src, find, ci) ? 1 : 0;
  if (!count) return { count: 0 };
  const out = all ? replaceAllStr(src, find, repl, ci) : replaceOnceStr(src, find, repl, ci);
  fs.writeFileSync(outPath, out, "utf8");
  return { count };
}

// ---------- разбор задачи ----------
// «слово байт» → «байт», «фразу "Иван Петров"» → «Иван Петров»
function stripLabel(s) {
  let x = cleanQuotes(String(s || "").trim());
  for (let i = 0; i < 2; i++) {
    const before = x;
    x = x.replace(/^(слово|слова|слове|фразу|фраза|фразы|текст|текста|выражение|словосочетание)\s+[«"'“”]?\s*/i, "");
    x = cleanQuotes(x.trim());
    if (x === before) break;
  }
  return x.trim();
}

function replaceResult(find, repl) {
  const f = stripLabel(find);
  const r = stripLabel(repl);
  if (!f || !r) return null;
  return { find: f, repl: r };
}

function parseReplace(text) {
  const t = String(text || "").trim();
  let m = t.match(/замени(?:ть)?\s+[«"'“”]?(.+?)[»"'“”]?\s+на\s+[«"'“”]?(.+?)[»"'“”]?\s*[.!]?$/i);
  if (m) {
    const r = replaceResult(m[1], m[2]);
    if (r) return r;
  }
  m = t.match(/замени(?:ть)?\s+(.+?)\s+(?:словом|текстом|на)\s+(.+)/i);
  if (m) {
    const r = replaceResult(m[1], m[2]);
    if (r) return r;
  }
  m = t.match(/(?:поменяй|исправь)\s+[«"'“”]?(.+?)[»"'“”]?\s+на\s+[«"'“”]?(.+?)[»"'“”]?\s*[.!]?$/i);
  if (m) {
    const r = replaceResult(m[1], m[2]);
    if (r) return r;
  }
  m = t.match(/(?:слово|фразу|текст)\s+[«"'“”]?(.+?)[»"'“”]?\s+(?:на|словом)\s+[«"'“”]?(.+?)[»"'“”]?\s*[.!]?$/i);
  if (m) {
    const r = replaceResult(m[1], m[2]);
    if (r) return r;
  }
  return null;
}

function parseDelete() {
  return null;
}

function cleanQuotes(s) {
  return String(s || "")
    .replace(/^[«"'“”]+/, "")
    .replace(/[»"'“”]+$/, "")
    .trim();
}

function parseDeletePhrase(text) {
  const m = String(text || "").match(/(?:удали(?:ть)?|убери|вырежи|убрать|вырезать)\s+(?:из\s+(?:документа|файла|текста)\s+)?(?:фразу|фразы|текст|слово|слова|предложение|кусок|часть)?\s*[«"'“”]?(.+?)[»"'“”]?\s*[.!]?$/i);
  if (!m) return null;
  const phrase = stripLabel(m[1]);
  if (!phrase) return null;
  if (/^(страниц|все|всё|всех|будильник|напоминание)/i.test(phrase)) return null;
  return phrase;
}

// «удали абзац, где написано X», «удали абзац с текстом X», «удали абзац: X»
function parseDeletePara(text) {
  const t = String(text || "");
  if (!/абзац/i.test(t)) return null;
  let m = t.match(/абзац[а-я]*[,\s]+(?:где|в котором|который)[^»"'“”]*?(?:написано|сказано|есть|содержит|содержится)\s*[«"'“”]?(.+?)[»"'“”]?\s*[.!]?$/i);
  if (!m) m = t.match(/абзац[а-я]*[^«»"'“”:]*[:\s]+[«"'“”]?(.+?)[»"'“”]?\s*[.!]?$/i);
  if (!m) return null;
  const phrase = cleanQuotes(m[1]).replace(/^(?:с\s+текстом|с\s+фразой|со\s+словами)\s*/i, "");
  return phrase || null;
}

function parseCell(text) {
  const t = String(text || "");
  let m = t.match(/\b([A-Z]{1,3}\d{1,5})\b/);
  if (!m) {
    m = t.match(/ячейк[аеу]\s+([A-Za-z]{1,3}\d{1,5})/i);
  }
  if (!m) return null;
  const cell = m[1].toUpperCase();
  let value = null;
  let v = t.match(/(?:на|=|:|поставь|впиши|запиши)\s*(="?[^".,]+"?|=?[A-ZА-Я][A-ZА-Я0-9()+\-*/. :,]*)\s*$/i);
  if (v) value = cleanQuotes(v[1]).trim();
  if (!value) {
    const f = t.match(/(=[A-ZА-Я0-9()+\-*/. :,]+)/);
    if (f) value = f[1].trim();
  }
  if (value !== null) value = value.replace(/^["'«»]+|["'«»]+$/g, "").trim();
  return { cell, value };
}

function parseSheet(text) {
  const m = String(text || "").match(/лист[ае]?\s+[«"'“”]?([^«»"'“”,.]+)[»"'“”]?/i);
  return m ? m[1].trim() : "";
}

// ---------- главный вход ----------
async function handle({ file, text, outDir, ask, extraFiles }) {
  const kind = kindOf(file);
  if (!kind) throw new Error("я умею работать только с Word (.docx), Excel (.xlsx), PDF и текстовыми файлами");
  if (!fs.existsSync(file)) throw new Error("файл не найден: " + path.basename(file));
  if (kind === "doc" || kind === "xls") {
    throw new Error("старый формат " + path.extname(file) + " я не умею править. Откройте файл и сохраните как " + (kind === "doc" ? ".docx" : ".xlsx"));
  }

  const dir = outDir || path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const t = String(text || "").trim();
  const tl = t.toLowerCase();

  // ---- Word ----
  if (kind === "docx") {
    const { zip, xml } = await docxLoad(fs.readFileSync(file));

    if (/^(что|покажи|расскажи|сколько|какое|прочитай)/.test(tl) || !t) {
      const info = await docxInfo(file);
      return { ok: true, text: info.text, info: true };
    }

    const delPara = parseDeletePara(t);
    if (delPara) {
      const out = outNameIn(dir, file);
      const r = docxDeletePara(xml, delPara);
      if (!r.count) return { ok: false, text: "Не нашёл абзац с текстом «" + delPara + "»." };
      await docxSave(zip, r.xml, out);
      return { ok: true, text: "Удалил абзацев: " + r.count + ".", outPath: out };
    }

    const rep = parseReplace(t);
    if (rep) {
      const out = outNameIn(dir, file);
      const r = docxReplace(xml, rep.find, rep.repl, true, true);
      if (!r.count) return { ok: false, text: "В документе нет текста «" + rep.find + "» — ничего не менял." };
      await docxSave(zip, r.xml, out);
      return { ok: true, text: "Заменил «" + rep.find + "» на «" + rep.repl + "»: " + r.count + " раз.", outPath: out };
    }

    const del = parseDeletePhrase(t);
    if (del) {
      const out = outNameIn(dir, file);
      let r = docxReplace(xml, del, "", true, true);
      if (!r.count) return { ok: false, text: "В документе нет текста «" + del + "» — ничего не менял." };
      await docxSave(zip, r.xml, out);
      return { ok: true, text: "Удалил «" + del + "»: " + r.count + " раз.", outPath: out };
    }

    if (/перепиши|перефраз|переформулир|изложи|исправь стиль|сделай текст/i.test(tl)) {
      if (!ask) return { ok: false, text: "Переписать текст сейчас не могу — модель не подключена." };
      const list = docxParas(xml);
      const plain = list.map((p) => p.text).join("\n");
      if (plain.length > 6000) return { ok: false, text: "Текст слишком длинный для переписывания (" + plain.length + " знаков). Скажите, какой фрагмент переписать." };
      const answer = await ask(
        "Перепиши текст ниже, сохранив смысл и язык. Верни ТОЛЬКО новый текст, без пояснений и без кавычек.\n\n" + plain
      );
      if (!answer || !answer.trim()) return { ok: false, text: "Модель не вернула текст, ничего не менял." };
      const lines = answer.trim().split(/\r?\n/).filter((x) => x.trim());
      if (lines.length !== list.length) {
        return {
          ok: false,
          text:
            "Переписанный текст не совпал по числу абзацев (" + lines.length + " вместо " + list.length + "), поэтому я не стал портить документ. Попробуйте переписать один абзац: «перепиши абзац: …».",
        };
      }
      let nextXml = xml;
      // заменяем с конца, чтобы не сбить индексы
      for (let i = list.length - 1; i >= 0; i--) {
        nextXml = nextXml.slice(0, list[i].start) + rebuildPara(list[i].xml, lines[i].trim()) + nextXml.slice(list[i].end);
      }
      const out = outNameIn(dir, file);
      await docxSave(zip, nextXml, out);
      return { ok: true, text: "Переписал текст (" + list.length + " абзацев).", outPath: out };
    }

    // просто показать содержимое
    const info = await docxInfo(file);
    return {
      ok: false,
      text:
        "Что сделать с документом? Я умею:\n— заменить текст: «замени старое на новое»\n— удалить фразу: «удали фразу …»\n— удалить абзац: «удали абзац, где написано …»\n— переписать текст: «перепиши текст»\n\nСейчас в документе:\n" +
        info.text,
    };
  }

  // ---- Excel ----
  if (kind === "xlsx") {
    if (/^(что|покажи|расскажи|сколько|какое|какие|прочитай)/.test(tl) || !t) {
      const info = await xlsxInfo(file);
      return { ok: true, text: info.text, info: true };
    }

    const cell = parseCell(t);
    const wantCell = cell && (cell.value !== null || /ячейк|формул|значени/i.test(tl));
    if (wantCell) {
      const out = outNameIn(dir, file);
      const sheet = parseSheet(t);
      const r = await xlsxSetCell(file, out, sheet, cell.cell, cell.value === null ? "" : cell.value);
      return {
        ok: true,
        text: "В листе «" + r.sheet + "» записал в ячейку " + r.cell + ": " + (cell.value || "(пусто)") + ".",
        outPath: out,
      };
    }

    const rep = parseReplace(t);
    if (rep) {
      const out = outNameIn(dir, file);
      const r = await xlsxReplaceText(file, out, rep.find, rep.repl, true);
      if (!r.count) return { ok: false, text: "В таблице нет текста «" + rep.find + "» — ничего не менял." };
      return { ok: true, text: how, outPath: out };
    }

    const info = await xlsxInfo(file);
    return {
      ok: false,
      text:
        "Что сделать с таблицей? Я умею:\n— записать значение или формулу: «в ячейку B2 поставь =SUM(A1:A10)»\n— заменить текст: «замени старое на новое»\n\nСейчас в файле:\n" +
        info.text,
    };
  }

  // ---- PDF ----
  if (kind === "pdf") {
    const info = await pdfInfo(file);
    if (/^(что|покажи|расскажи|сколько|какое|прочитай)/.test(tl) || !t) return { ok: true, text: info.text, info: true };

    if (extraFiles && extraFiles.length && /объедини|соедини|склей|сложи/i.test(tl)) {
      const out = outNameIn(dir, file);
      const r = await pdfMerge([file, ...extraFiles], out);
      return { ok: true, text: "Объединил PDF: страниц " + r.pages + ".", outPath: out };
    }

    const pages = parsePages(t, info.pages);
    if (/оставь|только/i.test(tl) && /страниц/i.test(tl)) {
      if (!pages.length) return { ok: false, text: "Не понял, какие страницы оставить. Всего их " + info.pages + "." };
      const out = outNameIn(dir, file);
      const r = await pdfKeep(file, out, pages);
      return { ok: true, text: "Оставил страниц: " + r.left + ", удалил: " + r.removed + ".", outPath: out };
    }
    if (/удали|убери|вырежи|убрать/i.test(tl) && /страниц/i.test(tl)) {
      if (!pages.length) return { ok: false, text: "Не понял, какие страницы удалить. Всего их " + info.pages + "." };
      const out = outNameIn(dir, file);
      const r = await pdfDelete(file, out, pages);
      return { ok: true, text: "Удалил страниц: " + r.removed + ", осталось: " + r.left + ".", outPath: out };
    }

    return {
      ok: false,
      text:
        "Что сделать с PDF? Я умею:\n— удалить страницы: «удали страницы 2-3»\n— оставить только нужные: «оставь страницы 1-5»\n— объединить PDF (прикрепите два и больше файлов)\n\n" +
        info.text +
        "\n\nТекст внутри PDF я не редактирую: PDF хранит страницы как картинку текста, а не как документ. Для правки текста лучше Word.",
    };
  }

  // ---- TXT / CSV ----
  const rep = parseReplace(t);
  if (!rep) {
    const src = fs.readFileSync(file, "utf8").slice(0, 2000);
    return { ok: false, text: "Что сделать с файлом? Например: «замени старое на новое».\n\nПервые строки:\n" + src };
  }
  const out = outNameIn(dir, file);
  let r = textReplace(file, out, rep.find, rep.repl, true, true);
  if (!r.count) return { ok: false, text: "В файле нет текста «" + rep.find + "»." };
  return { ok: true, text: "Заменил «" + rep.find + "» на «" + rep.repl + "»: " + r.count + " раз.", outPath: out };
}

module.exports = { handle, kindOf, kindName, outNameFor, outNameIn };
