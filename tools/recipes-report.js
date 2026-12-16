const r = require("C:/BaitDev/launcher/tools/recipes");
const fs = require("fs");
const out = [];
let gt = 0;
const g = { первое: 0, второе: 0, десерт: 0, напиток: 0 };
for (const c of r.CUISINES) {
  const list = r.load(c.key);
  const by = { первое: 0, второе: 0, десерт: 0, напиток: 0 };
  for (const d of list) by[d.cat] = (by[d.cat] || 0) + 1;
  gt += list.length;
  for (const k of Object.keys(g)) g[k] += by[k];
  out.push(`${c.name}: ${list.length} (первое ${by["первое"]}, второе ${by["второе"]}, десерт ${by["десерт"]}, напиток ${by["напиток"]})`);
}
out.push(`ИТОГО: ${gt} (первое ${g["первое"]}, второе ${g["второе"]}, десерт ${g["десерт"]}, напиток ${g["напиток"]})`);
fs.writeFileSync("C:/Users/Bite/AppData/Local/Temp/opencode/report.txt", out.join("\n"), "utf8");
console.log(out.join("\n"));
