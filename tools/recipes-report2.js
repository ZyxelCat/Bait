const r = require("C:/BaitDev/launcher/tools/recipes");
const fs = require("fs");
const norm = (s) =>
  String(s || "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9\s-]/g, " ").replace(/\s+/g, " ").trim();

const cats = ["первое", "второе", "десерт", "напиток"];
const seenAll = new Map();
const dupes = [];
const bad = [];
let total = 0;
const rows = [];
const grand = { первое: 0, второе: 0, десерт: 0, напиток: 0 };

for (const c of r.CUISINES) {
  const list = r.load(c.key);
  const by = { первое: 0, второе: 0, десерт: 0, напиток: 0 };
  for (const d of list) {
    total++;
    if (!cats.includes(d.cat)) bad.push(c.key + "/" + d.name + " cat=" + d.cat);
    if (!d.name || !d.ing || !d.steps) bad.push(c.key + "/" + d.name + " пустое поле");
    by[d.cat] = (by[d.cat] || 0) + 1;
    const key = norm(d.name);
    if (seenAll.has(key)) dupes.push(key + " | " + seenAll.get(key) + " & " + c.key);
    else seenAll.set(key, c.key);
  }
  grand.первое += by["первое"];
  grand.второе += by["второе"];
  grand.десерт += by["десерт"];
  grand.напиток += by["напиток"];
  rows.push({ name: c.name, key: c.key, n: list.length, ...by });
}

const out = [];
out.push("ВСЕГО: " + total + " (первое " + grand["первое"] + ", второе " + grand["второе"] + ", десерт " + grand["десерт"] + ", напиток " + grand["напиток"] + ")");
out.push("кухонь: " + r.CUISINES.length);
out.push("дублей названий: " + dupes.length);
out.push("битых записей: " + bad.length);
out.push("");
out.push("name\tkey\tn\tпервое\tвторое\tдесерт\tнапиток");
for (const x of rows) out.push([x.name, x.key, x.n, x["первое"], x["второе"], x["десерт"], x["напиток"]].join("\t"));
if (dupes.length) out.push("\nДУБЛИ:\n" + dupes.slice(0, 50).join("\n"));
if (bad.length) out.push("\nБИТЫЕ:\n" + bad.slice(0, 50).join("\n"));

fs.writeFileSync(process.env.LOCALAPPDATA + "/Temp/opencode/report2.txt", out.join("\n"), "utf8");
console.log("total", total, "dupes", dupes.length, "bad", bad.length, "cuisines", r.CUISINES.length);
