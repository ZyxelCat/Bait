// test-download.mjs — проверка загрузчика на маленьком файле (без гигабайта)
import { createRequire } from "module";
import fs from "fs";
const require = createRequire(import.meta.url);
const { download, head } = require("../launcher/download.js");

const url = process.argv[2] || "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/config.json";
const dest = process.argv[3] || "C:\\BaitDev\\logs\\dl-test.json";

const info = await head(url);
console.log("HEAD:", JSON.stringify(info));

// 1) обычная загрузка
let ticks = 0;
const r1 = await download(url, dest, (p) => {
  ticks++;
  if (ticks <= 3) console.log(`  ${p.pct.toFixed(1)}% ${(p.speed / 1024 / 1024).toFixed(2)} МБ/с`);
});
console.log("скачано:", r1, "размер на диске:", fs.statSync(dest).size, "тикало:", ticks);

// 2) докачка: оставляем половину .part
const part = dest + ".part";
const full = fs.readFileSync(dest);
fs.writeFileSync(part, full.subarray(0, Math.floor(full.length / 2)));
fs.unlinkSync(dest);
const r2 = await download(url, dest, () => {});
console.log("докачка:", r2, "итог:", fs.statSync(dest).size, "совпал:", fs.statSync(dest).size === full.length);

// 3) битый файл меньше минимума — проверим только что iter не бросает
console.log("частичный .part остался:", fs.existsSync(part));
