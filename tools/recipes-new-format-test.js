// Проверка новых блюд (-3) через настоящий вывод Байта: КБЖУ, граммовки, история.
const fs = require("fs");
const path = require("path");
process.chdir("C:/BaitDev");
const r = require("C:/BaitDev/launcher/tools/recipes");
const keys = ["ru", "asia", "gr", "uz", "ge", "am", "jp", "eu", "fr", "my", "vn", "kr"];
const newOnes = [];
for (const k of keys) for (const d of require(`C:/BaitDev/launcher/tools/recipes/data/${k}-3.js`)) newOnes.push({ key: k, name: d[0] });

const bad = { noKbju: [], noPortions: [], noHistory: [], noFind: [] };
const byHistory = {};
for (const item of newOnes) {
  const dish = r.findDish(item.name);
  if (!dish) { bad.noFind.push(item.name); continue; }
  const text = r.formatRecipe(dish);
  if (!/КБЖУ/.test(text)) bad.noKbju.push(item.name);
  if (!/Состав \(примерно на/.test(text)) bad.noPortions.push(item.name);
  let kind = "нет";
  if (/История \(по данным Википедии\)/.test(text)) kind = "вики";
  else if (/История:/.test(text)) kind = "ручная";
  else if (/О кухне:/.test(text)) kind = "кухня";
  byHistory[kind] = (byHistory[kind] || 0) + 1;
  if (kind === "нет") bad.noHistory.push(item.name);
}

const sample = ["Борщ", "Картофельная бабка", "Наси горенг с овощами", "Соба с овощами", "Кимчи из капусты быстрого приготовления"].map((n) => {
  const d = r.findDish(n);
  return d ? "=== " + d.name + " ===\n" + r.formatRecipe(d) : "=== " + n + " === не найдено";
});

const lines = [
  `новых блюд: ${newOnes.length}`,
  `история: ${JSON.stringify(byHistory)}`,
  `без КБЖУ: ${bad.noKbju.length} ${bad.noKbju.slice(0, 10).join("; ")}`,
  `без граммовок: ${bad.noPortions.length} ${bad.noPortions.slice(0, 10).join("; ")}`,
  `без истории: ${bad.noHistory.length} ${bad.noHistory.slice(0, 10).join("; ")}`,
  `не найдено поиском: ${bad.noFind.length} ${bad.noFind.slice(0, 10).join("; ")}`,
  "",
  "=== топ-списки ===",
  r.run({ cuisine: "ru", top: 3 }).split("\n").slice(0, 2).join("\n"),
  r.run({ cuisine: "jp", category: "первое", top: 3 }).split("\n").slice(0, 2).join("\n"),
  "",
  sample.join("\n\n"),
];
const out = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "recipes-new-format.txt");
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log("checked:", newOnes.length, "report:", out);
