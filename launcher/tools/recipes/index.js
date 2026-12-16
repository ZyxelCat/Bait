// Сборник рецептур: 20 кухонь, у каждой 200+ блюд.
// Данные лежат в ./data/<код>.js, <код>-2.js и <код>-3.js массивом [название, категория, ингредиенты, шаги].
// Категории: "первое", "второе", "десерт", "напиток".
const CUISINES = [
  { key: "ru", name: "русская", aliases: ["русская", "русской", "русскую", "российская", "russian"] },
  { key: "asia", name: "азиатская", aliases: ["азиатская", "азиатской", "азиатскую", "тайская", "asian"] },
  { key: "gr", name: "греческая", aliases: ["греческая", "греческой", "греческую", "греция", "greek"] },
  { key: "uz", name: "узбекская", aliases: ["узбекская", "узбекской", "узбекскую", "узбекистан", "uzbek"] },
  { key: "ge", name: "грузинская", aliases: ["грузинская", "грузинской", "грузинскую", "грузия", "georgian"] },
  { key: "am", name: "армянская", aliases: ["армянская", "армянской", "армянскую", "армения", "armenian"] },
  { key: "jp", name: "японская", aliases: ["японская", "японской", "японскую", "япония", "japanese", "суши"] },
  { key: "eu", name: "европейская", aliases: ["европейская", "европейской", "европейскую", "европа", "испанская", "european"] },
  { key: "fr", name: "французская", aliases: ["французская", "французской", "французскую", "франция", "french"] },
  { key: "my", name: "малазийская", aliases: ["малазийская", "малайзийская", "малазийской", "малайзии", "malaysian"] },
  { key: "vn", name: "вьетнамская", aliases: ["вьетнамская", "вьетнамской", "вьетнамскую", "вьетнам", "vietnamese"] },
  { key: "kr", name: "корейская", aliases: ["корейская", "корейской", "корейскую", "корея", "korean"] },
  { key: "it", name: "итальянская", aliases: ["итальянская", "итальянской", "итальянскую", "италия", "italian"] },
  { key: "mx", name: "мексиканская", aliases: ["мексиканская", "мексиканской", "мексиканскую", "мексика", "mexican"] },
  { key: "cn", name: "китайская", aliases: ["китайская", "китайской", "китайскую", "китай", "chinese"] },
  { key: "tr", name: "турецкая", aliases: ["турецкая", "турецкой", "турецкую", "турция", "turkish"] },
  { key: "us", name: "американская", aliases: ["американская", "американской", "американскую", "сша", "америка", "american"] },
  { key: "ind", name: "индийская", aliases: ["индийская", "индийской", "индийскую", "индия", "indian"] },
  { key: "br", name: "бразильская", aliases: ["бразильская", "бразильской", "бразильскую", "бразилия", "brazilian"] },
  { key: "lb", name: "ливанская", aliases: ["ливанская", "ливанской", "ливанскую", "ливан", "lebanese"] },
  { key: "ma", name: "марокканская", aliases: ["марокканская", "марокканской", "марокканскую", "марокко", "moroccan"] },
  { key: "pe", name: "перуанская", aliases: ["перуанская", "перуанской", "перуанскую", "перу", "peruvian"] },
  { key: "de", name: "немецкая", aliases: ["немецкая", "немецкой", "немецкую", "германия", "german"] },
  { key: "ar", name: "аргентинская", aliases: ["аргентинская", "аргентинской", "аргентинскую", "аргентина", "argentinian"] },
  { key: "id", name: "индонезийская", aliases: ["индонезийская", "индонезийской", "индонезийскую", "индонезия", "indonesian"] },
  { key: "il", name: "израильская", aliases: ["израильская", "израильской", "израильскую", "израиль", "israeli"] },
  { key: "gb", name: "британская", aliases: ["британская", "британской", "британскую", "англия", "английская", "british", "english"] },
  { key: "et", name: "эфиопская", aliases: ["эфиопская", "эфиопской", "эфиопскую", "эфиопия", "ethiopian"] },
];

const CATS = ["первое", "второе", "десерт", "напиток"];

const nutrition = require("./nutrition");
const history = require("./history");
const portions = require("./portions");

// название блюда — ссылка, по клику в окне отправляется «рецепт <название>»
function dishLink(name) {
  return "[" + name + "](bait:?d=" + encodeURIComponent(name) + ")";
}

const cache = {};

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function load(key) {
  if (cache[key]) return cache[key];
  let rows = [];
  for (const suffix of ["", "-2", "-3"]) {
    try {
      const part = require("./data/" + key + suffix + ".js");
      if (Array.isArray(part)) rows = rows.concat(part);
    } catch (e) {
      // файла может не быть — это нормально
    }
  }
  const list = (Array.isArray(rows) ? rows : []).map((r) => ({
    name: String(r[0] || "").trim(),
    cat: String(r[1] || "второе").trim().toLowerCase(),
    ing: String(r[2] || "").trim(),
    steps: String(r[3] || "").trim(),
    cuisine: key,
  }));
  cache[key] = list;
  return list;
}

function cuisineByText(text) {
  const t = norm(text);
  for (const c of CUISINES) {
    if (c.aliases.some((a) => t.includes(norm(a)))) return c;
  }
  return null;
}

function cuisineByKey(key) {
  return CUISINES.find((c) => c.key === key) || null;
}

function allDishes() {
  const out = [];
  for (const c of CUISINES) out.push(...load(c.key));
  return out;
}

function categoryByText(text) {
  const t = norm(text);
  if (/(перв|суп|борщ|щи|бульон)/.test(t)) return "первое";
  if (/(десерт|сладк|пирожн|торт|морожен|выпечк)/.test(t)) return "десерт";
  if (/(напит|компот|морс|квас|чай|кофе|сок|коктейл)/.test(t)) return "напиток";
  if (/(втор|горяч|основн)/.test(t)) return "второе";
  return "";
}

// «топ 50 блюд японской кухни», «50 блюд русской кухни», «топ 100 русской»
function parseTop(text) {
  const t = norm(text);
  if (!/(блюд|кухн|рецепт|топ)/.test(t)) return 0;
  const m = t.match(/(?:топ|top)[\s-]*(\d{1,4})/) || t.match(/(\d{1,4})\s*(?:блюд|рецепт)/) || t.match(/(?:топ|top)\s+(\d{1,4})/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  if (!n || n < 1) return 0;
  return Math.min(n, 1000);
}

// ингредиенты из фразы «есть курица, рис и лук»
function parseIngredients(text) {
  let t = String(text || "").toLowerCase();
  t = t.replace(/^(у меня есть|есть|имеется|в холодильнике|дома есть|осталось)\s*/i, "");
  t = t.replace(/^(что|чего)\s+(можно\s+)?(приготовить|сделать|поесть|сварить|пожарить)\s*/i, "");
  t = t.replace(/^(из|с)\s+/i, "");
  // хвост «— что приготовить» в конце фразы
  t = t.replace(/[\s—–-]*(что|чего)\s+(можно\s+)?(приготовить|сделать|поесть|сварить|пожарить).*$/i, "");
  t = t.replace(/^[\s—–-]+|[\s—–-]+$/g, "");
  return t
    .split(/[,;•\n]+|\s+и\s+|\s+\+\s+/)
    .map((s) => norm(s).trim())
    .filter((s) => s.length >= 2 && !/^(что|приготовить|поесть|можно|есть|у меня|в холодильнике|дома|из)$/.test(s));
}

// слова-синонимы, чтобы «курицу» совпадала с «курица», «картошку» с «картофель»
const SYN = [
  ["куриц", "курин", "куриц", "цыплен"],
  ["картоф", "картошк", "картофел"],
  ["помидор", "томат"],
  ["баклажан", "баклаж"],
  ["кабачок", "кабачк"],
  ["морков", "морковк"],
  ["свекл", "свекл", "буряк"],
  ["лук", "луков", "лучок"],
  ["говядин", "телятин", "мясо"],
  ["свинин", "мясо"],
  ["рис", "рисов"],
  ["макарон", "паст", "спагетт", "вермишел"],
  ["сыр", "сырок", "творог"],
  ["яйц", "яиц", "яйк"],
  ["молок", "молоч", "сливк"],
  ["хлеб", "батон", "булк"],
  ["рыб", "рыбк", "лосос", "треск"],
  ["капуст", "капустк"],
  ["боб", "фасол", "горох", "чечевиц"],
];

function canon(word) {
  const w = norm(word);
  for (const group of SYN) {
    if (group.some((g) => w.includes(g))) return group[0];
  }
  return w.slice(0, 5);
}

function ingWords(ing) {
  return String(ing || "")
    .split(/[,;]+/)
    .map((s) => norm(s).replace(/\s*(по вкусу|для подачи|для соуса|немного|щепотка|по желанию).*$/i, "").trim())
    .filter((s) => s.length >= 3);
}

function scoreDish(dish, userWords) {
  const want = ingWords(dish.ing);
  if (!want.length) return null;
  const have = new Set(userWords.map(canon));
  const hit = [];
  const miss = [];
  for (const phrase of want) {
    const words = phrase.split(/\s+/).filter((w) => w.length >= 3);
    const matched = words.find((w) => {
      const c = canon(w);
      return have.has(c) || userWords.some((u) => u.includes(c) || c.includes(u));
    });
    if (matched) hit.push(phrase);
    else miss.push(phrase);
  }
  if (!hit.length) return null;
  const share = hit.length / want.length;
  return { dish, hit, miss, share };
}

function formatRecipe(d) {
  const cu = cuisineByKey(d.cuisine);
  const cat = CATS.includes(d.cat) ? d.cat : "второе";
  const lay = portions.layout(d);
  const parts = [
    `**${d.name}** (${cu ? cu.name : ""} кухня, ${cat})`,
    `Состав (примерно на ${lay.portionsText}): ${lay.text}`,
    `Приготовление: ${d.steps}`,
  ];
  const kbju = nutrition.formatItems(lay.items, lay.portions);
  if (kbju) parts.push(kbju);
  const hist = history.find(d.name, d.cuisine);
  if (hist) parts.push("**История:** " + hist);
  else {
    const w = history.wikiText(d.name);
    if (w) parts.push("**История:** " + w + " (по данным Википедии)");
    else {
      const about = history.cuisineAbout(d.cuisine);
      if (about) parts.push("**О кухне:** " + about);
    }
  }
  return parts.join("\n\n");
}

function formatTop(key, n, cat) {
  const cu = cuisineByKey(key);
  const list = load(key);
  if (!cu || !list.length) return "Пока нет блюд этой кухни.";
  let rows = list;
  if (cat) rows = rows.filter((d) => d.cat === cat);
  const total = rows.length;
  const want = n > 0 ? Math.min(n, total) : total;
  const shown = rows.slice(0, want);
  const groups = {};
  for (const d of shown) (groups[d.cat] = groups[d.cat] || []).push(d.name);
  const lines = [`**${cu.name[0].toUpperCase() + cu.name.slice(1)} кухня** — ${shown.length} из ${total} блюд:`];
  let idx = 0;
  for (const c of CATS) {
    if (!groups[c] || !groups[c].length) continue;
    lines.push(`\n**${c[0].toUpperCase() + c.slice(1)}** (${groups[c].length}):`);
    groups[c].forEach((name) => {
      idx += 1;
      lines.push(`${idx}. ${dishLink(name)}`);
    });
  }
  if (n > 0 && total > want) lines.push(`\nВ базе всего ${total} блюд этой кухни — попросите «топ ${total}», чтобы увидеть все.`);
  lines.push("\nНажмите на название блюда — покажу состав, шаги, КБЖУ и историю.");
  return lines.join("\n");
}

function formatSuggestions(text, limit = 6) {
  const words = parseIngredients(text);
  if (!words.length) return "";
  // если продуктов мало, порог ниже — иначе почти ничего не находится
  const minShare = words.length <= 2 ? 0.18 : 0.34;
  const scored = [];
  for (const d of allDishes()) {
    const s = scoreDish(d, words);
    if (s && s.share >= minShare) scored.push(s);
  }
  scored.sort((a, b) => b.share - a.share || b.hit.length - a.hit.length);
  if (!scored.length) {
    return "По этим продуктам ничего не нашлось. Напишите продукты через запятую, например: «есть курица, рис, лук, морковь».";
  }
  // берём не больше двух блюд с одной кухни, чтобы предложение было из разных кухонь
  const perCuisine = {};
  const picked = [];
  for (const s of scored) {
    const k = s.dish.cuisine;
    perCuisine[k] = (perCuisine[k] || 0) + 1;
    if (perCuisine[k] <= 2) picked.push(s);
    if (picked.length >= limit) break;
  }
  const lines = [`**Что можно приготовить из того, что есть** (нашлось ${scored.length}):`];
  picked.forEach((s, i) => {
    const cu = cuisineByKey(s.dish.cuisine);
    const miss = s.miss.slice(0, 3);
    // разделитель — пустая строка только МЕЖДУ пунктами: иначе markdown начинает новый список и все номера становятся 1
    if (i) lines.push("");
    lines.push(
      `**${i + 1}.** ${dishLink(s.dish.name)} — ${cu ? cu.name : ""} кухня, ${s.dish.cat}`,
      `   Совпало: ${s.hit.join(", ")}` + (miss.length ? ` Требуется докупить: ${miss.join(", ")}` : ""),
    );
  });
  lines.push("", "Нажмите на название блюда — покажу состав, шаги, КБЖУ и историю.");
  return lines.join("\n");
}

function findDish(text) {
  const t = norm(text);
  // ищем самое длинное название, которое целиком входит в запрос:
  // «рецепт онигири с кунжутом» должно найти «Онигири с кунжутом», а не «Онигири»
  let best = null;
  let bestLen = 0;
  for (const d of allDishes()) {
    const n = norm(d.name);
    if (!n) continue;
    if (t.includes(n) && n.length > bestLen) {
      best = d;
      bestLen = n.length;
    }
  }
  if (best) return best;
  // «борщ» в «рецепт украинского борща»
  for (const d of allDishes()) {
    const n = norm(d.name);
    const first = n.split(" ")[0];
    if (first.length >= 4 && t.includes(first)) {
      if (!best || n.length > norm(best.name).length) best = d;
    }
  }
  return best;
}

// разбор запроса: что именно просят
function parseRequest(text) {
  const t = norm(text);
  const top = parseTop(text);
  const cuisine = cuisineByText(text);
  const cat = categoryByText(text);
  const dish = findDish(text);
  const asksIngredients = /(что (можно )?(приготовить|сделать|поесть|сварить|пожарить)|из (чего|продуктов)|есть (в холодильнике|дома)?|в холодильнике|предложи рецепт|подбери рецепт)/i.test(text);
  const asksRecipe = /(рецепт|как приготовить|как сварить|как пожарить|приготовление)/i.test(text);

  if (asksIngredients && !dish) {
    const ings = parseIngredients(text);
    if (ings.length) return { ingredients: ings.join(", ") };
  }
  if (asksIngredients) {
    const ings = parseIngredients(text);
    if (ings.length) return { ingredients: ings.join(", ") };
  }
  if (dish && (asksRecipe || t.split(" ").length <= 4)) return { dish: dish.name };
  if (top && cuisine) return { cuisine: cuisine.key, top, ...(cat ? { category: cat } : {}) };
  if (cuisine && (top || cat || /блюд|кухн/.test(t))) return { cuisine: cuisine.key, ...(top ? { top } : { top: 20 }), ...(cat ? { category: cat } : {}) };
  if (asksRecipe && dish) return { dish: dish.name };
  if (cat && /(блюд|рецепт|покажи|список)/.test(t)) return { category: cat, top: 30 };
  return null;
}

function run(args) {
  const a = args || {};
  if (a.dish) {
    const d = findDish(a.dish) || allDishes().find((x) => norm(x.name) === norm(a.dish));
    if (!d) return `Рецепт «${a.dish}» не найден. Скажите, например: «рецепт борща» или «топ 20 блюд русской кухни».`;
    return formatRecipe(d);
  }
  if (a.ingredients) {
    const out = formatSuggestions(a.ingredients, Math.max(1, Math.min(12, Number(a.top) || 6)));
    return out;
  }
  if (a.cuisine) {
    const cu = cuisineByKey(a.cuisine) || cuisineByText(a.cuisine);
    if (!cu) {
      return "Не знаю такую кухню. Есть: " + CUISINES.map((c) => c.name).join(", ") + ".";
    }
    const n = Number(a.top) > 0 ? Math.min(Number(a.top), 1000) : 20;
    return formatTop(cu.key, n, a.category || "");
  }
  if (a.category) {
    const lines = [`**Блюда категории «${a.category}» по кухням:**`];
    const limit = Math.max(1, Math.min(10, Number(a.top) || 5));
    for (const cu of CUISINES) {
      const rows = load(cu.key).filter((d) => d.cat === a.category).slice(0, limit);
      if (rows.length) lines.push(`\n${cu.name[0].toUpperCase() + cu.name.slice(1)}: ` + rows.map((d) => dishLink(d.name)).join(", "));
    }
    return lines.join("\n");
  }
  return (
    "Сборник рецептур: " +
    CUISINES.map((c) => c.name).join(", ") +
    " кухни.\nПримеры: «топ 50 блюд японской кухни», «топ 100 русской кухни», «есть курица, рис, лук — что приготовить», «рецепт борща»."
  );
}

module.exports = {
  CUISINES,
  CATS,
  run,
  parseRequest,
  findDish,
  formatRecipe,
  cuisineByText,
  load,
  count: () => allDishes().length,
};
