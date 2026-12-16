process.chdir("C:/BaitDev");
const r = require("../launcher/tools/recipes");
const history = require("../launcher/tools/recipes/history");

// 1) пример из жалобы
const bad = r.load("vn").find((d) => d.name === "Овощи с кокосом");
console.log("--- Овощи с кокосом ---");
console.log(r.formatRecipe(bad).split("\n\n").slice(3).join("\n\n"));

// 2) покрытие
let total = 0, manual = 0, wiki = 0, about = 0, none = [];
for (const c of r.CUISINES) {
  for (const d of r.load(c.key)) {
    total++;
    if (history.find(d.name, d.cuisine)) manual++;
    else if (history.wikiText(d.name)) wiki++;
    else if (history.cuisineAbout(d.cuisine)) about++;
    else none.push(d.name);
  }
}
console.log({ total, manual, wiki, about, none: none.length });

// 3) кросс-кухонные: история без метки своей кухни, но с чужой
const MARKS = [
  ["ru", /(русск|славян|сибир|советск)/i], ["ua", /(украин)/i], ["by", /(белорус)/i], ["pl", /(польск)/i],
  ["it", /(итал|сицил|неапол)/i], ["fr", /(франц|прованс)/i], ["jp", /(япон)/i], ["cn", /(китай)/i],
  ["kr", /(коре)/i], ["vn", /(вьетнам)/i], ["th", /(тайск)/i], ["in", /(инди)/i], ["uz", /(узбек|среднеазиат)/i],
  ["ge", /(грузин)/i], ["am", /(армян)/i], ["gr", /(греческ)/i], ["de", /(немец)/i], ["es", /(испан)/i],
  ["tr", /(турец)/i], ["mx", /(мексик|латинск)/i],
];
const ALLOW = {
  ru: ["ru", "ua", "by", "pl"], asia: ["cn", "th", "jp", "in", "kr", "vn", "uz"], gr: ["gr"],
  uz: ["uz", "tr", "ru"], ge: ["ge", "am"], am: ["am", "ge"], jp: ["jp"],
  eu: ["it", "fr", "de", "es", "ru", "pl", "gr", "tr"], fr: ["fr", "it"],
  my: ["cn", "in", "th"], vn: ["vn", "cn", "th"], kr: ["kr", "jp", "cn"],
};
const bad2 = [];
for (const c of r.CUISINES) {
  for (const d of r.load(c.key)) {
    const t = history.find(d.name, c.key);
    if (!t) continue;
    const marks = MARKS.filter(([, re]) => re.test(t)).map(([k]) => k);
    if (!marks.length) continue;
    const allowed = ALLOW[c.key] || [c.key];
    if (!marks.includes(c.key) && !marks.some((m) => allowed.includes(m))) bad2.push(`[${c.key}] ${d.name} (${marks})`);
  }
}
console.log("чужих историй:", bad2.length);
console.log(bad2.slice(0, 20).join("\n"));
