const fs = require("fs");
const f = "C:/BaitDev/launcher/tools/recipes/data/ge-2.js";
const drop = ["Рагу из баклажанов и перца", "Картофель с ткемали"];
const lines = fs.readFileSync(f, "utf8").split(/\r?\n/).filter((l) => !drop.some((d) => l.startsWith('["' + d + '"')));
fs.writeFileSync(f, lines.join("\r\n"), "utf8");
delete require.cache[require.resolve(f)];
const a = require(f);
console.log(a.length, a.length === 100 ? "OK" : "NOT 100");
