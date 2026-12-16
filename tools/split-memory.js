// Разносит длинный журнал из MEMORY.md в memory/16-journal.md, оставляя в MEMORY.md указатель.
const fs = require("fs");
const path = require("path");
const home = process.env.USERPROFILE;
const dir = path.join(home, ".config", "opencode");
const memFile = path.join(dir, "MEMORY.md");
const journalFile = path.join(dir, "memory", "16-journal.md");

const text = fs.readFileSync(memFile, "utf8");
const marker = "## Что сделано 14.11.2026";
const idx = text.indexOf(marker);
if (idx < 0) {
  console.log("marker not found, nothing to do");
  process.exit(0);
}
const head0 = text.slice(0, idx).replace(/\s+$/, "");
const head = head0.includes("16-journal.md")
  ? head0
  : head0.replace(
      "| `memory/15-bait-app.md` | Байт как отдельное приложение: план А, llama.cpp вместо Ollama, установщик, ловушки запуска |",
      "| `memory/15-bait-app.md` | Байт как отдельное приложение: план А, llama.cpp вместо Ollama, установщик, ловушки запуска |\n| `memory/16-journal.md` | полный журнал работ по датам |",
    );
const journal = text.slice(idx).trim();

const journalDoc = [
  "# Журнал работ Байта (полная история)",
  "",
  "Вынесено из MEMORY.md, чтобы тот оставался коротким. Искать: `bite-search` по словам.",
  "",
  journal,
  "",
].join("\n");

const shortTail = [
  "## Журнал работ",
  "Полная история по датам (14.11–09.12.2026) — `memory/16-journal.md`; ищи `bite-search`, а не читай всё.",
  "",
  "Самое свежее и важное:",
  "- 08–09.12: сборник рецептур — 12 кухонь, файлы `data/<код>.js`, `-2.js`, `-3.js`; `load()` читает `[\"\", \"-2\", \"-3\"]`; всего 2752 блюда (352 новых на простых продуктах). `findDish()` берёт самое длинное совпадение названия.",
  "- Рецепт: состав с граммовками (`portions.js`), КБЖУ (`nutrition.js`), история (`history.js`: ручная → Википедия → справка о кухне). Кнопка «Кухня» шлёт «топ 400 …».",
  "- ⚠️ В `agent.js` топ монет (`parseTopRequest`) отключён для еды (`foodAsk`), иначе «топ 5 блюд узбекской кухни» отвечал крипто-ценами.",
  "- Правки видны только после `node tools\\copy-recipes.js` и перезапуска Байта.",
  "",
].join("\n");

fs.mkdirSync(path.join(dir, "memory"), { recursive: true });
fs.writeFileSync(journalFile, journalDoc, "utf8");
fs.writeFileSync(memFile, head + "\n\n" + shortTail, "utf8");
console.log("journal:", journalDoc.length, "memory:", (head + "\n\n" + shortTail).length);
