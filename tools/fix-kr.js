const fs = require("fs");
const p = "C:/BaitDev/launcher/tools/recipes/data/kr.js";
let s = fs.readFileSync(p, "utf8");
const lines = s.split(/\r?\n/);
let idx = lines.findIndex((l) => l.startsWith('["Кимчи из редьки", "десерт"'));
if (idx >= 0) {
  lines[idx] = '["Редька в сиропе", "десерт", "редька, сахар, вода, лимон", "Нарезать редьку и засолить. Сварить сироп из сахара и воды. Опустить редьку в сироп и охладить."]';
}
fs.writeFileSync(p, lines.join("\r\n"), "utf8");
delete require.cache[require.resolve(p)];
const a = require(p);
const c = {};
for (const r of a) c[r[1]] = (c[r[1]] || 0) + 1;
console.log(a.length, JSON.stringify(c));
