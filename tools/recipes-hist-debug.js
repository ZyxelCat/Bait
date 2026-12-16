const fs = require("fs");
const path = require("path");
process.chdir("C:/BaitDev");
const r = require("C:/BaitDev/launcher/tools/recipes");
const hist = require("C:/BaitDev/launcher/tools/recipes/history");
const names = ["Щи из квашеной капусты", "Гороховый суп с гренками", "Морс из брусники", "Жареный рис с яйцом", "Картофельная бабка"];
const lines = [];
for (const n of names) {
  const d = r.findDish(n);
  if (!d) { lines.push(n + " -> не найдено"); continue; }
  lines.push(`--- ${n}`);
  lines.push(`cuisine: ${d.cuisine}`);
  lines.push(`find: ${JSON.stringify(hist.find(d.name, d.cuisine))}`);
  lines.push(`wiki: ${JSON.stringify(hist.wikiText(d.name))}`);
  lines.push(`about: ${JSON.stringify(hist.cuisineAbout(d.cuisine))}`);
  lines.push("format tail: " + JSON.stringify(r.formatRecipe(d).slice(-160)));
}
const out = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "recipes-hist-debug.txt");
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log(out);
