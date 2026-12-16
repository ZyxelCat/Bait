// Сбор истории блюд из русской Википедии.
// Берёт названия, для которых нет истории в history.js, ищет точную статью,
// оставляет 1-2 первых предложения и пишет в launcher/tools/recipes/history-wiki.json
//
// Запуск: node tools/build-history.js
const fs = require("fs");
const path = require("path");
const r = require("../launcher/tools/recipes");
const history = require("../launcher/tools/recipes/history");
const rules = require("./history-rules");

const OUT = path.join(__dirname, "..", "launcher", "tools", "recipes", "history-wiki.json");

function norm(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

async function batch(titles) {
  const url =
    "https://ru.wikipedia.org/w/api.php?action=query&format=json&redirects=1" +
    "&prop=extracts&exintro=1&explaintext=1&titles=" +
    titles.map(encodeURIComponent).join("|");
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "BaitRecipeHistory/1.0 (local app)" } });
    if (res.status === 429) {
      await new Promise((s) => setTimeout(s, 5000));
      continue;
    }
    if (!res.ok) return [];
    const data = await res.json();
    return data.query && data.query.pages ? Object.values(data.query.pages) : [];
  }
  return [];
}

(async () => {
  const names = [];
  const cuisines = {};
  for (const c of r.CUISINES) {
    for (const d of r.load(c.key)) {
      if (history.find(d.name, c.key)) continue;
      if (!names.includes(d.name)) names.push(d.name);
      (cuisines[d.name] = cuisines[d.name] || []).push(c.key);
    }
  }
  console.log("искать:", names.length);

  const result = {};
  for (let i = 0; i < names.length; i += 40) {
    const part = names.slice(i, i + 40);
    const pages = await batch(part);
    const map = {};
    for (const p of pages) {
      if (p.missing !== undefined) continue;
      const t = rules.cleanWiki(p.extract || "");
      if (t.length < 80) continue;
      if (!rules.looksLikeFood(t)) continue;
      map[norm(p.title)] = t;
    }
    for (const name of part) {
      const t = map[norm(name)];
      if (t && rules.goodForCuisines(t, cuisines[name] || [])) result[name] = t;
    }
    console.log(`  ${Math.min(i + 40, names.length)}/${names.length}: всего найдено ${Object.keys(result).length}`);
    await new Promise((s) => setTimeout(s, 2500));
  }

  fs.writeFileSync(OUT, JSON.stringify(result, null, 1), "utf8");
  console.log("записано в", OUT, "—", Object.keys(result).length, "блюд");
})();
