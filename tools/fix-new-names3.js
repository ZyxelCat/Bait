// Третий проход: аккуратные скобки-уточнения (основа 3-4 буквы), без «соль-соль».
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

const stem = (w) => {
  const n = norm(w);
  return n.length >= 5 ? n.slice(0, 3) : n;
};

const oldCodes = ["ru", "asia", "gr", "uz", "ge", "am", "jp", "eu", "fr", "my", "vn", "kr"];
const newCodes = ["it", "mx", "cn", "tr", "us", "ind", "br", "lb"];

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
      let name = r[0].replace(/\s+\([^()]+\)$/, "");
      let n = norm(name);
      if (seen.has(n)) {
        const ingr = String(r[2])
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        let cand = null;
        for (const ing of ingr) {
          const st = stem(ing);
          if (st && norm(name).includes(st)) continue;
          const test = name + " (" + ing.toLowerCase() + ")";
          if (!seen.has(norm(test))) {
            cand = test;
            break;
          }
        }
        if (!cand) {
          // все ингредиенты уже в названии — берём любой первый и добавляем «2»
          let base2 = name;
          let i = 2;
          while (seen.has(norm(base2))) {
            base2 = name + " " + i;
            i++;
          }
          cand = base2;
        }
        lines.push(`${k}${suf}: «${r[0]}» -> «${cand}»`);
        name = cand;
        seen.add(norm(name));
      } else {
        seen.add(n);
      }
      r[0] = name;
      keep.push(r);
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

const out = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "fix-names3.txt");
fs.writeFileSync(out, ["renamed: " + lines.length, ...lines, "", "removed: " + removed.length, ...removed, "", "totalNew: " + totalNew + " totalAll: " + totalAll].join("\n"), "utf8");
console.log("renamed:", lines.length, "removed:", removed.length, "totalNew:", totalNew, "totalAll:", totalAll);
console.log("report:", out);
