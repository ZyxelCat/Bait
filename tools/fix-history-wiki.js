// Убирает из текстов Википедии знаки ударения (комбинируемые) и лишние пробелы.
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "launcher", "tools", "recipes", "history-wiki.json");
const data = JSON.parse(fs.readFileSync(file, "utf8"));
let n = 0;
for (const k of Object.keys(data)) {
  const before = data[k];
  data[k] = String(before)
    .normalize("NFC")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*»\s*/g, "» ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
  if (data[k] !== before) n++;
}
fs.writeFileSync(file, JSON.stringify(data, null, 1), "utf8");
console.log("поправлено записей:", n, "всего:", Object.keys(data).length);
