// Проверка нового набора (-3): дубли названий, категории, пустые поля, количество.
// Отчёт пишется в файл (UTF-8), в консоль — только ASCII.
const fs = require("fs");
const path = require("path");
process.chdir("C:/BaitDev");
const base = "C:/BaitDev/launcher/tools/recipes/data/";
const keys = ["ru", "asia", "gr", "uz", "ge", "am", "jp", "eu", "fr", "my", "vn", "kr"];
const CATS = ["первое", "второе", "десерт", "напиток"];
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const problems = [];
const seen = new Map();
const lines = [];
let totalNew = 0;
let totalAll = 0;

for (const k of keys) {
  const old = [];
  for (const s of ["", "-2"]) {
    try {
      old.push(...require(base + k + s + ".js"));
    } catch (e) {}
  }
  const neu = require(base + k + "-3.js");
  totalNew += neu.length;
  totalAll += old.length + neu.length;
  const oldNames = new Set(old.map((r) => norm(r[0])));
  const byCat = {};
  for (const r of neu) {
    const [name, cat, ing, steps] = r;
    byCat[cat] = (byCat[cat] || 0) + 1;
    if (!name || !cat || !ing || !steps) problems.push(`[${k}] пустое поле: ${name}`);
    if (!CATS.includes(cat)) problems.push(`[${k}] плохая категория «${cat}» у ${name}`);
    if (String(ing).length < 10) problems.push(`[${k}] короткий состав: ${name}`);
    if (String(steps).length < 25) problems.push(`[${k}] короткие шаги: ${name}`);
    if (oldNames.has(norm(name))) problems.push(`[${k}] дубль с базой: ${name}`);
    if (seen.has(norm(name))) problems.push(`дубль между файлами: ${name} (${seen.get(norm(name))} и ${k})`);
    else seen.set(norm(name), k);
  }
  lines.push(`${k}: ${neu.length} ${JSON.stringify(byCat)}`);
}

lines.unshift(`новых блюд: ${totalNew}, всего в базе: ${totalAll}`);
lines.push(`проблем: ${problems.length}`);
lines.push(...problems);
const out = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "recipes-new-check.txt");
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log("new:", totalNew, "all:", totalAll, "problems:", problems.length);
console.log("report:", out);
