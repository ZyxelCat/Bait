// Примерная раскладка ингредиентов по граммам для блюда.
// Считается по типу продукта и категории блюда (первое/второе/десерт/напиток).
// Это ориентир «на 4 порции» (десерт — на 6), а не точная технологическая карта.

const TYPES = [
  // специи проверяем первыми: «перец» не должен стать болгарским перцем
  { t: "spice", k: ["перец черн", "перец красн", "перец молот", "перец горош", "паприк", "куркум", "зира", "кориандр", "барбарис", "хмели", "лавров", "гвоздик", "кардамон", "мускат", "шафран", "орегано", "тимьян", "розмарин", "кориц", "ванил", "специ", "пряност", "имбир", "васаби", "чили", "перец чили", "кумин", "тмин", "анис", "бербере", "карри", "шафран"] },
  { t: "powder", k: ["какао", "разрыхлит", "сода", "желатин", "крахмал", "пудр"] },
  { t: "greens", k: ["зелен", "укроп", "петрушк", "кинз", "базилик", "мята", "лук зелен", "зеленый лук", "шпинат", "салат", "руккол", "черемш", "нори", "водоросл"] },
  { t: "garlic", k: ["чеснок"] },
  { t: "onion", k: ["лук"] },
  { t: "root", k: ["морков", "корень", "пастернак"] },
  { t: "potato", k: ["картоф", "картошк"] },
  { t: "vegetable", k: ["капуст", "помидор", "томат", "огурц", "перец", "кабачк", "баклаж", "тыкв", "свекл", "гриб", "шампиньон", "кукуруз", "горошек", "редис", "редьк", "реп", "сельдер", "спарж", "брокколи", "авокадо", "оливк", "маслин", "каперс", "боб", "фасол", "горох", "чечевиц", "нут", "батат", "фенхель", "брюссельск", "маниок"] },
  { t: "fruit", k: ["яблок", "банан", "лимон", "лайм", "апельсин", "мандарин", "груш", "виноград", "клубник", "земляник", "вишн", "черешн", "слив", "смородин", "малин", "крыжовник", "брусник", "клюкв", "ананас", "манго", "изюм", "кураг", "чернослив", "финик", "персик", "абрикос", "гуава", "папай", "маракуй", "личи", "айва", "инжир", "гранат", "арбуз", "дын", "ревен", "хурм"] },
  { t: "nut", k: ["орех", "грецк", "миндал", "кешью", "фундук", "арахис", "кедров", "кунжут"] },
  { t: "bread", k: ["хлеб", "батон", "булк", "багет", "лаваш", "пита", "сухар", "паниров", "печенье", "тесто", "тарт", "маца", "тортиль", "лепешк", "лепёшк", "инжер", "фокачч"] },
  { t: "sugar", k: ["сахар", "мед", "сироп", "варень", "джем", "повидл", "сгущен", "шоколад", "карамел"] },
  { t: "flour", k: ["мук", "крахмал", "какао", "разрыхлит", "сода", "дрожж", "желатин"] },
  { t: "egg", k: ["яйц", "яиц", "белок", "желток"] },
  { t: "cheese", k: ["сыр", "брынз", "сулугуни", "моцарелл", "пармезан", "фета", "рикотт", "маскарпоне", "адыгейск", "халуми"] },
  { t: "dairy", k: ["сметан", "творог", "йогурт", "кефир", "ряженк", "простокваш", "айран", "мацони"] },
  { t: "fat", k: ["масло", "маргарин", "сало", "шпик", "жир"] },
  { t: "sauce", k: ["соус", "паста томат", "томатн паст", "кетчуп", "майонез", "горчиц", "хрен", "аджик", "мисо", "уксус", "вино", "тахини", "сальс", "песто", "чимичурри", "дульсе"] },
  { t: "grain", k: ["рис", "греч", "пшен", "перлов", "овсян", "геркулес", "булгур", "кус-кус", "манк", "макарон", "спагетт", "вермишел", "лапш", "удон", "фунчоз", "хлоп", "кускус", "киноа", "полент", "тапиок"] },
  { t: "protein", k: ["говяж", "свин", "баран", "телятин", "кури", "цыплен", "индейк", "фарш", "колбас", "сосиск", "бекон", "грудинк", "корейк", "окорок", "ветчин", "рыб", "лосос", "семг", "форел", "треск", "минтай", "хек", "судак", "тунец", "сельд", "скумбр", "кревет", "кальмар", "миди", "икр", "тофу", "печень", "сердц", "язык", "буженин", "шейк", "ребр", "краб", "утк", "кролик", "хамон", "темпе"] },
  { t: "liquid", k: ["вода", "бульон", "молок", "сливк", "кокосов", "сок", "чай", "кофе", "пиво", "квас"] },
];

const PORTIONS = { первое: 4, второе: 4, десерт: 6, напиток: 4 };

// вес по типу и категории блюда: [граммы]
const GRAMS = {
  первое: { protein: 350, grain: 100, potato: 300, vegetable: 200, onion: 70, garlic: 15, root: 80, greens: 20, spice: 5, powder: 10, fat: 30, liquid: 1500, sauce: 40, dairy: 100, cheese: 60, egg: 1, sugar: 10, flour: 20, fruit: 100, bread: 60, nut: 30 },
  второе: { protein: 500, grain: 300, potato: 500, vegetable: 300, onion: 120, garlic: 20, root: 120, greens: 30, spice: 6, powder: 10, fat: 50, liquid: 250, sauce: 60, dairy: 200, cheese: 120, egg: 3, sugar: 40, flour: 250, fruit: 200, bread: 150, nut: 50 },
  десерт: { protein: 200, grain: 150, potato: 0, vegetable: 100, onion: 0, garlic: 0, root: 0, greens: 10, spice: 3, powder: 20, fat: 150, liquid: 200, sauce: 30, dairy: 300, cheese: 250, egg: 3, sugar: 120, flour: 250, fruit: 300, bread: 200, nut: 80 },
  напиток: { protein: 0, grain: 30, potato: 0, vegetable: 50, onion: 0, garlic: 0, root: 0, greens: 10, spice: 3, powder: 10, fat: 0, liquid: 1000, sauce: 20, dairy: 200, cheese: 20, egg: 0, sugar: 60, flour: 20, fruit: 200, bread: 20, nut: 20 },
};

function norm(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

function typeOf(name) {
  const n = norm(name);
  // «соль» — приправа, но не «фасоль»: проверяем слово целиком
  if (/(^|\s)соль(\s|$)/.test(n)) return "spice";
  // «перец» без уточнения — приправа; «перец болгарский/сладкий» — овощ
  if (n.includes("перец") && !/(болгар|сладк)/.test(n)) return "spice";
  // томатная паста — соус, а не помидоры
  if (n.includes("паст") && n.includes("томат")) return "sauce";
  for (const t of TYPES) {
    for (const k of t.k) if (n.includes(k)) return t.t;
  }
  return "vegetable";
}

function round(g) {
  if (g >= 100) return Math.round(g / 5) * 5 || 5;
  return Math.max(1, Math.round(g));
}

function weightFor(type, cat, liquidCount) {
  const table = GRAMS[cat] || GRAMS.второе;
  let g = table[type];
  if (g === undefined) g = 100;
  if (type === "egg") {
    const n = Math.max(1, g);
    return { amount: n, unit: "шт", grams: n * 55, type };
  }
  if (type === "spice") return { amount: Math.max(1, Math.round(g)), unit: "г", grams: Math.max(1, Math.round(g)), type };
  if (type === "liquid") {
    // если жидкостей несколько (например, кофе и вода) — делим объём
    if (liquidCount >= 2) g = cat === "напиток" ? 500 : Math.round(g / 2);
    return { amount: round(g), unit: "мл", grams: round(g), type };
  }
  return { amount: round(g), unit: "г", grams: round(g), type };
}

function portionsWord(n) {
  const tail = n % 100;
  const d = n % 10;
  if (tail >= 11 && tail <= 14) return n + " порций";
  if (d === 1) return n + " порция";
  if (d >= 2 && d <= 4) return n + " порции";
  return n + " порций";
}

// { items: [{name, amount, unit, grams, type}], portions, text, category }
function layout(dish) {
  const cat = ["первое", "второе", "десерт", "напиток"].includes(dish.cat) ? dish.cat : "второе";
  const portions = PORTIONS[cat] || 4;
  const raw = String(dish.ing || "")
    .split(/[,;]+/)
    .map((s) => s.replace(/\s*\([^)]*\)/g, "").trim())
    .filter((s) => s.length >= 2);

  const types = raw.map((name) => typeOf(name));
  const liquidCount = types.filter((t) => t === "liquid").length;
  const proteinCount = types.filter((t) => t === "protein").length;

  const items = [];
  let hasLiquid = false;
  raw.forEach((name, i) => {
    const type = types[i];
    if (type === "liquid") hasLiquid = true;
    const w = weightFor(type, cat, liquidCount);
    // в солянке и подобных супах мяса несколько видов — делим вес между ними
    if (type === "protein" && proteinCount >= 2 && (cat === "первое" || cat === "второе")) {
      const base = cat === "первое" ? 350 : 500;
      const g = Math.max(120, Math.round(base / proteinCount / 25) * 25);
      items.push({ name, amount: g, unit: "г", grams: g, type });
    } else {
      items.push({ name, ...w });
    }
  });
  // для супов и напитков без жидкости добавляем воду — иначе не сварить
  if (!hasLiquid && (cat === "первое" || cat === "напиток")) {
    const ml = cat === "первое" ? 1500 : 1000;
    items.push({ name: "вода" + (cat === "первое" ? " для бульона" : ""), amount: ml, unit: "мл", grams: ml, type: "liquid" });
  }

  const text = items.map((i) => `${i.name} — ${i.amount} ${i.unit}`).join(", ");

  return { items, portions, portionsText: portionsWord(portions), text, category: cat };
}

module.exports = { layout, typeOf, PORTIONS, portionsWord };
