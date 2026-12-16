// Второй проход: убираем нелепые «по-X» и уточняем названия ингредиентом в скобках.
const fs = require("fs");
const path = require("path");
process.chdir("C:/BaitDev");
const base = "C:/BaitDev/launcher/tools/recipes/data/";

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const oldCodes = ["ru", "asia", "gr", "uz", "ge", "am", "jp", "eu", "fr", "my", "vn", "kr"];
const newCodes = ["it", "mx", "cn", "tr", "us", "ind", "br", "lb"];
const adjSuffixes = [
  " по-итальянски",
  " по-мексикански",
  " по-китайски",
  " по-турецки",
  " по-американски",
  " по-индийски",
  " по-бразильски",
  " по-ливански",
];

const seen = new Set();
function addOld(k) {
  for (const s of ["", "-2", "-3"]) {
    const p = base + k + s + ".js";
    if (!fs.existsSync(p)) continue;
    for (const r of require(p)) seen.add(norm(r[0]));
  }
}
for (const k of oldCodes) addOld(k);

const lines = [];
const files = [];
let totalNew = 0;

for (const k of newCodes) {
  for (const suf of ["", "-2"]) {
    const p = base + k + suf + ".js";
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, "utf8");
    const header = (src.match(/^\/\/.*$/m) || ["// " + k])[0];
    const rows = require(p).slice();
    const keep = [];
    for (const r of rows) {
      // откатить суффикс кухни
      for (const sfx of adjSuffixes) {
        if (r[0].endsWith(sfx)) {
          r[0] = r[0].slice(0, -sfx.length);
          break;
        }
      }
      const n = norm(r[0]);
      if (seen.has(n)) {
        const ingr = String(r[2])
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        let cand = null;
        for (const ing of ingr) {
          const w = ing.toLowerCase();
          if (n.includes(norm(w))) continue;
          const test = r[0] + " (" + w + ")";
          if (!seen.has(norm(test))) {
            cand = test;
            break;
          }
        }
        if (!cand) cand = r[0] + " 2";
        lines.push(`${k}${suf}: «${r[0]}» -> «${cand}»`);
        r[0] = cand;
        seen.add(norm(cand));
        keep.push(r);
      } else {
        seen.add(n);
        keep.push(r);
      }
    }
    files.push({ p, k, suf, header, rows: keep });
    totalNew += keep.length;
  }
}

let totalAll = 2752 + totalNew;
const removed = [];
while (totalAll > 4000) {
  for (let i = files.length - 1; i >= 0 && totalAll > 4000; i--) {
    const f = files[i];
    while (f.rows.length > 0 && totalAll > 4000) {
      const r = f.rows.pop();
      removed.push(`${f.k}${f.suf}: удалён «${r[0]}»`);
      totalAll--;
      totalNew--;
    }
  }
}

for (const f of files) {
  const body = f.rows
    .map((r) => "  [" + r.map((x) => JSON.stringify(x)).join(", ") + "],")
    .join("\n");
  fs.writeFileSync(f.p, f.header + "\nmodule.exports = [\n" + body + "\n];\n", "utf8");
}

const out = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "fix-names2.txt");
fs.writeFileSync(out, ["renamed: " + lines.length, ...lines, "", "removed: " + removed.length, ...removed, "", "totalNew: " + totalNew + " totalAll: " + totalAll].join("\n"), "utf8");
console.log("renamed:", lines.length, "removed:", removed.length, "totalNew:", totalNew, "totalAll:", totalAll);
console.log("report:", out);
