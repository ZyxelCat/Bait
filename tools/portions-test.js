const r = require("../launcher/tools/recipes");
const portions = require("../launcher/tools/recipes/portions");
const nutrition = require("../launcher/tools/recipes/nutrition");

const cases = [
  ["ru", "Рассольник"],
  ["ru", "Гороховый суп с копчёностями"],
  ["uz", "Плов"],
  ["fr", "Крем-брюле"],
  ["vn", "Кофе по-вьетнамски"],
];

for (const [key, name] of cases) {
  const d = r.load(key).find((x) => x.name === name) || r.findDish(name);
  if (!d) { console.log("НЕ НАЙДЕНО:", name); continue; }
  const full = r.formatRecipe(d);
  console.log("=== " + d.name + " [" + d.cuisine + "/" + d.cat + "]");
  console.log(full.split("\n\n").slice(0, 2).join("\n"));
  console.log(full.split("\n\n").slice(3, 4).join("\n"));
  console.log("");
}

// сколько ингредиентов не опознано для КБЖУ
const unknown = {};
let totalItems = 0;
for (const c of r.CUISINES) {
  for (const d of r.load(c.key)) {
    const lay = portions.layout(d);
    for (const it of lay.items) {
      totalItems++;
      if (!nutrition.findFood(String(it.name).toLowerCase().replace(/ё/g, "е"))) unknown[it.name] = (unknown[it.name] || 0) + 1;
    }
  }
}
const top = Object.entries(unknown).sort((a, b) => b[1] - a[1]).slice(0, 40);
console.log("ингредиентов всего:", totalItems, "не опознано видов:", Object.keys(unknown).length);
console.log(top.map(([n, k]) => n + " (" + k + ")").join(", "));

// разумность общего веса по категориям
const bad = [];
for (const c of r.CUISINES) {
  for (const d of r.load(c.key)) {
    const lay = portions.layout(d);
    const w = lay.items.reduce((s, i) => s + i.grams, 0);
    if (d.cat === "первое" && (w < 500 || w > 3200)) bad.push(d.cuisine + "/" + d.name + " " + w);
    if (d.cat === "второе" && (w < 400 || w > 2600)) bad.push(d.cuisine + "/" + d.name + " " + w);
  }
}
console.log("странный вес:", bad.length, bad.slice(0, 10).join(", "));
