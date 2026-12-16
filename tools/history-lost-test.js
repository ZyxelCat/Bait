// Что потеряли после перехода на поиск по началу слова, и где сработали короткие корни.
const r = require("../launcher/tools/recipes");
const H = require("../launcher/tools/recipes/history");

const HISTORY = require("fs")
  .readFileSync("C:/BaitDev/launcher/tools/recipes/history.js", "utf8")
  .match(/const HISTORY = \[([\s\S]*?)\n\];/)[1];

const entries = [];
for (const m of HISTORY.matchAll(/\{ k: \[([^\]]+)\], t:/g)) {
  const keys = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  entries.push(keys);
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

const lost = [];
const shortHits = [];
for (const c of r.CUISINES) {
  for (const d of r.load(c.key)) {
    const n = norm(d.name);
    const words = n.split(" ");
    const now = H.find(d.name);
    // старое поведение — подстрока
    let old = false;
    for (const keys of entries) for (const k of keys) if (n.includes(k)) old = true;
    if (old && !now) lost.push(`[${c.key}] ${d.name}`);
    if (now && !old) shortHits.push(`[${c.key}] ${d.name}`);
    if (now) {
      for (const keys of entries) {
        for (const k of keys) {
          if (k.length <= 3 && words.includes(k)) {
            // проверим, что это не случайное слово
            if (!["щи", "уха", "фо", "дал", "ча".slice(0, 2)].includes(k)) shortHits.push(`? ${k} → ${d.name}`);
          }
        }
      }
    }
  }
}
console.log("потеряли историю:", [...new Set(lost)].length);
console.log([...new Set(lost)].slice(0, 60).join("\n"));
console.log("\nсработало по короткому корню:", [...new Set(shortHits)].length);
console.log([...new Set(shortHits)].slice(0, 40).join("\n"));
