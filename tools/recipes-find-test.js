// Поиск блюда по фразе: проверяем, что сложные названия находятся целиком.
const fs = require("fs");
const path = require("path");
process.chdir("C:/BaitDev");
const r = require("C:/BaitDev/launcher/tools/recipes");
const cases = [
  "Онигири с кунжутом",
  "рецепт самса с горохом",
  "кимчи из капусты быстрого приготовления",
  "моти с кунжутом",
  "рецепт борща",
  "борщ",
  "плов",
  "плов с курицей в казане",
  "картофель фри по-французски",
  "котлеты из гороха",
  "наси горенг с овощами",
  "тархун",
  "напиток тархун с лимоном",
  "хачапури",
  "суши",
];
const lines = [];
for (const c of cases) {
  const d = r.findDish(c);
  lines.push(`${c} -> ${d ? d.name + " [" + d.cuisine + "]" : "не найдено"}`);
}
const out = path.join(process.env.LOCALAPPDATA, "Temp", "opencode", "recipes-find.txt");
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log(out);
