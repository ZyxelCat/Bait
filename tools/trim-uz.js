const fs = require("fs");
const f = "C:/BaitDev/launcher/tools/recipes/data/uz-2.js";
const drop = [
  "Салат из огурцов с луком",
  "Салат из моркови с чесноком",
  "Салат из баклажанов с помидорами",
  "Салат из перца с чесноком",
  "Салат из фасоли с луком",
  "Салат из свёклы с чесноком",
  "Салат из кабачков с чесноком",
  "Салат из курицы с овощами",
  "Компот из сухофруктов",
  "Пирог с урюком",
];
const lines = fs.readFileSync(f, "utf8").split(/\r?\n/).filter((l) => !drop.some((d) => l.startsWith('["' + d + '"')));
fs.writeFileSync(f, lines.join("\r\n"), "utf8");
delete require.cache[require.resolve(f)];
const a = require(f);
const c = {};
for (const r of a) c[r[1]] = (c[r[1]] || 0) + 1;
console.log(a.length, JSON.stringify(c));
