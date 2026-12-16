// Повторная проверка готового history-wiki.json теми же правилами.
const fs = require("fs");
const path = require("path");
const r = require("../launcher/tools/recipes");
const rules = require("./history-rules");

const file = path.join(__dirname, "..", "launcher", "tools", "recipes", "history-wiki.json");
const data = JSON.parse(fs.readFileSync(file, "utf8"));

function cuisinesOf(name) {
  const out = [];
  for (const c of r.CUISINES) if (r.load(c.key).some((d) => d.name === name)) out.push(c.key);
  return out;
}

let kept = 0, dropped = 0;
const log = [];
for (const name of Object.keys(data)) {
  const text = data[name];
  const ok = rules.looksLikeFood(text) && rules.goodForCuisines(text, cuisinesOf(name));
  if (ok) kept++;
  else { log.push(name + " | " + text.slice(0, 90)); delete data[name]; dropped++; }
}
fs.writeFileSync(file, JSON.stringify(data, null, 1), "utf8");
console.log({ kept, dropped });
console.log(log.join("\n"));
