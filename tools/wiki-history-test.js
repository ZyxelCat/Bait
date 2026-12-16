// Пробный прогон: сколько названий блюд есть в русской Википедии.
// Батчами по 40 через titles=... (до 50 названий за запрос).
const r = require("../launcher/tools/recipes");
const history = require("../launcher/tools/recipes/history");

function norm(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

const sample = [];
for (const c of r.CUISINES) {
  const rows = r.load(c.key).filter((d) => !history.find(d.name));
  sample.push(...rows.slice(0, 8).map((d) => d.name));
}

async function batch(titles) {
  const url =
    "https://ru.wikipedia.org/w/api.php?action=query&format=json&redirects=1" +
    "&prop=extracts&exintro=1&explaintext=1&titles=" +
    titles.map(encodeURIComponent).join("|");
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "BaitRecipeCheck/0.1 (local)" } });
    if (res.status === 429) {
      await new Promise((s) => setTimeout(s, 3000));
      continue;
    }
    if (!res.ok) return [];
    const data = await res.json();
    return data.query && data.query.pages ? Object.values(data.query.pages) : [];
  }
  return [];
}

(async () => {
  const found = [];
  const missing = [];
  for (let i = 0; i < sample.length; i += 40) {
    const part = sample.slice(i, i + 40);
    const pages = await batch(part);
    const byNorm = {};
    for (const p of pages) {
      if (p.missing !== undefined) continue;
      const text = String(p.extract || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      byNorm[norm(p.title)] = { title: p.title, text };
    }
    for (const name of part) {
      const hit = byNorm[norm(name)];
      if (hit && hit.text.length > 80) found.push({ name, ...hit });
      else missing.push(name);
    }
    await new Promise((s) => setTimeout(s, 2000));
  }
  for (const f of found) console.log("ЕСТЬ  ", f.name, "→", f.title, `(${f.text.length} симв.)`);
  console.log("\nнет:", missing.join(", "));
  console.log(`\nнашлось ${found.length} из ${sample.length}`);
})();
