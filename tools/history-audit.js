// Аудит: не приклеилась ли история чужой кухни.
const r = require("../launcher/tools/recipes");
const history = require("../launcher/tools/recipes/history");

const MARK = [
  ["ru", /(русск|славян|сибир|советск)/i],
  ["ua", /(украин)/i],
  ["by", /(белорус)/i],
  ["pl", /(польск)/i],
  ["it", /(итал|сицил|неапол)/i],
  ["fr", /(франц|прованс)/i],
  ["jp", /(япон)/i],
  ["cn", /(китай)/i],
  ["kr", /(коре)/i],
  ["vn", /(вьетнам)/i],
  ["th", /(тайск)/i],
  ["in", /(инди)/i],
  ["uz", /(узбек|среднеазиат)/i],
  ["ge", /(грузин)/i],
  ["am", /(армян)/i],
  ["gr", /(греческ)/i],
  ["de", /(немец)/i],
  ["es", /(испан)/i],
  ["tr", /(турец)/i],
  ["mx", /(мексик|латинск)/i],
];

// какие метки допустимы для кухни блюда
const OK = {
  ru: ["ru", "ua", "by", "pl", "советск"],
  asia: ["cn", "th", "jp", "in", "kr", "vn", "uz"],
  gr: ["gr"],
  uz: ["uz", "tr", "ru"],
  ge: ["ge", "am", "ru"],
  am: ["am", "ge"],
  jp: ["jp"],
  eu: ["it", "fr", "de", "es", "ru", "pl", "gr", "tr"],
  fr: ["fr", "it"],
  my: ["cn", "in", "th"],
  vn: ["vn", "cn", "th"],
  kr: ["kr", "jp", "cn"],
};

let withHistory = 0;
const suspicious = [];
for (const c of r.CUISINES) {
  for (const d of r.load(c.key)) {
    const t = history.find(d.name);
    if (!t) continue;
    withHistory++;
    const marks = MARK.filter(([, re]) => re.test(t)).map(([k]) => k);
    if (!marks.length) continue;
    const allowed = OK[c.key] || [];
    const bad = marks.filter((m) => !allowed.includes(m) && m !== "советск");
    // своя кухня в тексте тоже считается: «русская кухня» для ru — хорошо
    if (bad.length && !marks.includes(c.key)) {
      suspicious.push({ cuisine: c.key, name: d.name, marks, text: t.slice(0, 70) });
    }
  }
}

console.log("блюд с ручной историей:", withHistory);
console.log("подозрительных:", suspicious.length);
for (const s of suspicious.slice(0, 60)) {
  console.log(`- [${s.cuisine}] ${s.name} (${s.marks.join(",")}) — ${s.text}`);
}
