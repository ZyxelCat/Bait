const r = require("../launcher/tools/recipes");

const cases = [
  ["ru", "Солянка мясная"],
  ["ru", "Борщ"],
  ["eu", "Тирамису"],
  ["jp", "Суши с лососем"],
  ["kr", "Кимчи-чиге"],
  ["my", "Наси горенг"],
];
for (const [key, name] of cases) {
  const d = r.load(key).find((x) => x.name === name) || r.findDish(name);
  if (!d) { console.log("НЕ НАЙДЕНО:", key, name); continue; }
  const txt = r.formatRecipe(d);
  const line = txt.split("\n\n").find((s) => s.startsWith("Состав"));
  const kb = txt.split("\n\n").find((s) => s.startsWith("**КБЖУ"));
  console.log("=== " + d.name + " [" + d.cat + "]");
  console.log(line);
  console.log(kb);
  console.log("");
}
