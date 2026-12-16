// Быстрый просмотр новых блюд после правок (граммовки, КБЖУ, история).
const fs = require("fs");
const path = require("path");
process.chdir("C:/BaitDev");
const r = require("C:/BaitDev/launcher/tools/recipes");
const names = [
  "Кимчи из капусты быстрого приготовления",
  "Онигири с кунжутом",
  "Самса с горохом",
  "Картофельная бабка",
  "Соба с овощами",
  "Наси горенг с овощами",
  "Быстрый? нет",
];
const out = [];
for (const n of names.slice(0, 6)) {
  const d = r.findDish(n);
  out.push("=== " + n + " ===");
  out.push(d ? r.formatRecipe(d) : "НЕ НАЙДЕНО");
  out.push("");
}
const file = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "new-dishes-look2.txt");
fs.writeFileSync(file, out.join("\n"), "utf8");
console.log(file);
