// stress.js - ударения для нейроголоса Silero.
// Silero понимает знак «+» перед ударной гласной: «б+елки», «белк+и».
// Здесь словарь омографов (одно написание - разный смысл) с правилами по контексту
// и короткий список слов, где часто ошибаются.
// Для системного голоса (SAPI) не применяется: он «+» читает вслух.

const VOWELS = "аеёиоуыэюя";

// сколько символов вокруг (в среднем 45 = несколько слов)
const NEAR = 80;

// ---------- омографы ----------
// stem  - какие словоформы трогаем
// rules - правила по контексту: re и номер ударной гласной (0, 1, ... или "last")
// def   - ударение, если ни одно правило не сработало; null = не трогать
const HOMO = [
  {
    // бе́лки (звери) / белки́ (вещество)
    stem: /^белк(а|и|е|у|ой|ою|ам|ами|ах)?$/i,
    rules: [
      { re: /(жир|углевод|аминокислот|протеин|мяс|яйц|творог|рыб|птиц|со[ейя]|бобов|калори|рацион|диет|питан|мышц|спортсмен|молок|кефир|омлет|творож)/i, v: "last" },
      { re: /(лес|дерев|орех|грыз|прыга|дупл|шубк|хвост|звер|охот|пушист|рыж)/i, v: 0 },
    ],
    def: 0,
  },
  {
    // за́мок (здание) / замо́к (дверной)
    stem: /^зам(?:ок|к(?:а|е|у|ом|и|ов|ам|ами|ах)?)$/i,
    rules: [
      { re: /(старинн|средневеков|рыцарск|крепост|дворц|башн|гор[ае]|скал|стен)/i, v: 0 },
      { re: /(висит|на двер|двер|ключ|закрыть|закрыт|навесн|запор|кодов|скважин|запереть|запер|откры|повеси|встав|почтов|замок на двер|код)/i, v: "last" },
    ],
    def: "last",
    def: "last",
  },
  {
    // му́ка (страдание) / мука́ (порошок)
    stem: /^мук(а|и|е|у|ой|ою|ам|ами|ах)$/i,
    rules: [
      { re: /(пшенич|ржан|кукурузн|овсян|блин|хлеб|тест|просе|мешок|сорт|грамм|стакан|ложк|испеч|мучн|пирог)/i, v: "last" },
      { re: /(мучени|страдан|терза|душевн|адск|тоск)/i, v: 0 },
    ],
    def: "last",
  },
  {
    // о́рган (биологический) / орга́н (музыкальный)
    stem: /^орган(а|у|ом|е|ы|ов|ам|ами|ах)?$/i,
    rules: [
      { re: /(музыкальн|звуча|играет|концерт|зал|церковн|собор|клавиш|бах|труб)/i, v: "last" },
    ],
    def: 0,
  },
  {
    // сто́ит (цена, «не стоит») / стои́т (стоит на месте)
    // исключение по просьбе пользователя (13.12.2026): «ничего не стоит» читаем «сто+ит»
    stem: /^стоит$/i,
    rules: [
      { re: /(ничего|ничто|ничегошеньки)\s+не\s+стоит/i, v: "last" },
      { re: /(сколько|цен|дорого|дешев|не\s+стоит|стоит\s+ли|того\s+стоит)/i, v: 0 },
      { re: /(на|в|у|под|за|около|возле|рядом|посреди)\s+[а-яё]|(стол|пол|стен|угол|двор|улиц|окн|машин|дом|очеред)/i, v: "last" },
    ],
    def: null,
  },
  {
    // ду́хи (парфюм и привидения: д+ухи) / духи́ только зл|тьм|воздух|небес (дух+и)
    stem: /^дух(и|ов|ам|ами|ах)$/i,
    rules: [
      { re: /(зл(а|ой|ые|ые|ых|ые|ым|и)|тьм(а|ы|е)|воздух|небес|злыми|князь|злом)/i, v: "last" },
      { re: /(парфюм|аромат|пахн|флакон|пшик|туалетн|нанес|душист|шанель|привид|вызвать|изгнать|лесн|душа)/i, v: 0 },
    ],
    def: 0,
  },
  {
    // пи́ли (пить) / пили́ (пилой)
    stem: /^пили$/i,
    rules: [
      { re: /(дров|дерев|бревн|доск|пилой|пилк|опилк)/i, v: "last" },
    ],
    def: 0,
  },
  {
    // а́тлас (книга) / атла́с (ткань)
    stem: /^атлас(а|у|ом|е|ы|ов|ах)?$/i,
    rules: [
      { re: /(шёлк|шелк|гладк|блеск|ткань|лент|платье|наряд)/i, v: "last" },
    ],
    def: 0,
  },
  {
    // ко́злы (сиденье) / козлы́ (животные)
    stem: /^козл(ы|ам|ами|ах)$/i,
    rules: [
      { re: /(пасут|пасти|стад|рога|бород|козёл|козел|животн|козлят)/i, v: "last" },
    ],
    def: 0,
  },
  {
    // стре́лки (часов) / стрелки́ (указатели, люди)
    stem: /^стрелк(а|и|ам|ами|ах)$/i,
    rules: [
      { re: /(час|минут|циферблат|секунд)/i, v: 0 },
    ],
    def: "last",
  },
  {
    // по́лки (мебель) / полки́ (военные)
    stem: /^полк(и|ам|ами|ах)$/i,
    rules: [
      { re: /(солдат|арми|рот[аы]|воин|боец|знамен|фронт|дивизи)/i, v: "last" },
      { re: /(шкаф|мебел|книг|стеллаж|кухн|стен|одёж|одеж|полк[аи]\s+для)/i, v: 0 },
    ],
    def: 0,
  },
  {
    // гво́здики (гвозди) / гвозди́ки (цветы)
    stem: /^гвоздик(и|ам|ами|ах)?$/i,
    rules: [
      { re: /(цвет|букет|бутон|клумб|раст|красн|белы|розов|пахн)/i, v: "last" },
    ],
    def: 0,
  },
  {
    // ви́дение (точка зрения) / виде́ние (призрак)
    stem: /^видени(е|я|ем|и|й)$/i,
    rules: [
      { re: /(документ|программ|стратег|научн|мир|концепц|проект)/i, v: 0 },
      { re: /(призрак|привид|явил|ночн|мистическ)/i, v: "last" },
    ],
    def: null,
  },
  {
    // у́гольный (от уголь) / уго́льный (от угол)
    stem: /^угольн(ый|ая|ое|ые|ых|ому|ой|ым)$/i,
    rules: [
      { re: /(шахт|топлив|разрез|пласт|пыль|бассейн|уголь)/i, v: 0 },
      { re: /(квартир|комнат|угол|мебел)/i, v: 1 },
    ],
    def: null,
  },
  { // дорогой-пРИЛ (все формы дорог+ой/ая/ое/ие/ого/ому/им/их/ими/ую/ей - удар на гласную ПОСЛЕ «дорог», деф2; НЕ контекст цена/подарок).
    // творительный сущ «идти дорогой через лес» = д+орогой по контексту по/идти/через/лес (v0).
    stem: /^дорог(?:ой|ая|ое|ие|ого|ому|им|их|ими|ы|а|у|ую|ей|ою|ой|его|ем|ех|ий|ым|ими)$/i,
    rules: [
      { re: /(по |^по|идти|пути|через|лес|троп|полем|степью|край|дол|по дороге)/i, v: 0 },
    ],
    def: 2,
  },
  { // дорогой (прилагательное: дорог+ой/ая/ое/ие/ого/ому/им/их/ими/ую/ей - удар на 2-й о, НЕ last)
    stem: /^дорог(?:ой|ая|ое|ие|ого|ому|им|их|ими|ы|а|у|ую|ей|ою|ой|его|ем|ех|ие)$/i,
    rules: [
      { re: /(подарок|цена|купил|дорого стоит|стоимост|плат|рубл|счёт|заказ|магазин|дешевле|недорого)/i, v: 0 },
      { re: /(друг|милый|мой|родн|знаком|человек|парень|обращен|любим|родн|знаком)/i, v: 1 },
    ],
    def: 1,
  },
  { // дорого (наречие, всегда д+орого)
    stem: /^дорого$/i,
    rules: [],
    def: 0,
  },
  { // дорога/дороги/дорогу/дороге (существительное: дорог+а/и/у/е - 2-я о)
    stem: /^дорог[аиуе]$/i,
    rules: [
      { re: /(домой|дорога домой|длинная|короткая|лесная|просёлочн|шоссе|грунтов|ехать|шла|шёл|по дороге|заметает|развезло)/i, v: 1 },
    ],
    def: 1,
  },
  { // пила (инструмент: пил+а - деф) / пила (пить: п+ила чай/воду)
    stem: /^пил[а-яё]*$/i,
    rules: [
      { re: /(чай|воду|налил|выпил|за столом|глоток|пить|над столом|налил|выпи|пила чай)/i, v: 0 },
      { re: /(дров|дерев|бревн|доск|пилк|опилк|инструмент|столяр|пилить|раб|упала|лежит|острая|тупая|ржавая|бензопила|цепная|алмазная|ручная|столярн|на столе|со стола)/i, v: 1 },
    ],
    def: 1,
  },
  { // ноша-существительное: н+оша/н+оши/н+оше/н+ошей/н+ошу (нести/тяжёлую/взвалить/свою ношу/лежит/ноша бывает)
    stem: /^нош(?:а|и|е|ей|ой|ою|ам|ами|ах)$/i,
    rules: [
      { re: /(нести|взвалить|тяжкую нош|тяжёлую ношу|свою ношу|нести нош|тяжести|ноша на|лежит нош|ноша бывает|ноша на плеч|тяжёлую нош)/i, v: 0 },
    ],
    def: 0,
  },
  { // ношу-глагол (носить): нош+у всегда (форма строго «ношу» — сумку/очки/воду/обиду)
    stem: /^ношу$/i,
    rules: [
      { re: /(нести|взвалить|тяжёлую ношу|тяжкую нош|свою ношу|нести нош|ноша лежит|лежит ноша|ноша на|ноша на плеч|тяжести|тяжёлую нош)/i, v: 0 },
            { re: /(носил|приношу|кормлю|перенош|возил|передав|инфекци|болезн|грипп|температур|вирус|воду|вёдр|ведр|вода|передат|таска|надев|в рук|портфел|рюкзак|пальто|груз|сумк|очки|обид|в ведре|в себе)/i, v: "last" },
    ],
    def: "last",
  },
  { // мели (молоть: мел+и повелительное деф1; мука-контекст v1 тоже) / водный контекст (м+ели лодки)
    stem: /^мел[а-яё]*$/i,
    rules: [
      { re: /(муку|сено|траву|луг|пшениц|ферм|зерн|соль|кофемол|молот|мелю)/i, v: 1 },
      { re: /(лодк|мор|речка|поплыл|берего|пристань|вод|океан|якор)/i, v: 0 },
    ],
    def: 1,
  },

];

// ---------- частые ошибки ударения ----------
// слово (по формам) -> номер ударной гласной
const FIXED = [
  { stem: /^договор(а|у|ом|е|ы|ов|ам|ами|ах)?$/i, v: "last" },
  { stem: /^(по)?звон(ит|ишь|ите|ят|и|ю)$/i, v: "last" },
  { stem: /^красив(ее|ей|ейший|ейшая|ейшее)$/i, v: 1 },
  { stem: /^(торты|тортов|тортам|тортами|тортах)$/i, v: 0 },
  { stem: /^(банты|бантов|бантам|бантами|бантах)$/i, v: 0 },
  { stem: /^(шарфы|шарфов|шарфам|шарфами|шарфах)$/i, v: 0 },
  { stem: /^щавел(ь|я|ю|ем|е)$/i, v: "last" },
  { stem: /^каталог(а|у|ом|е|и|ов|ам|ами|ах)?$/i, v: "last" },
  { stem: /^квартал(а|у|ом|е|ы|ов|ам|ами|ах)?$/i, v: "last" },
  { stem: /^жалюзи$/i, v: "last" },
  { stem: /^досуг(а|ом|е)?$/i, v: "last" },
  { stem: /^средств(а|ам|ами|ах)?$/i, v: 0 },
  { stem: /^оптов(ый|ая|ое|ые|ых|ому|ой|ым)$/i, v: 0 },  // оптовая -> о+птовая (первая о)
  { stem: /^сливов(ый|ая|ое|ые|ых|ому|ой|ым)$/i, v: 0 },
  { stem: /^эксперт(а|у|ом|е|ы|ов|ам|ами|ах)?$/i, v: "last" },
  { stem: /^кухонн(ый|ая|ое|ые|ых|ому|ой|ым)$/i, v: 0 },
  { stem: /^украинск(ий|ая|ое|ие|их|ому|ой|им)$/i, v: 2 },  // укра+инский
    { stem: /^украин(а|у|ой|ы|ам|ами|ах|ец|цы|цев|цам|цами|цах)$/i, v: 2 },  // укрАина->удар «и» 3-я гласная: укра+ина/укра+инец/укра+инцы
  { stem: /^украинк(а|и|е|у|ой|ам|ами|ах)$/i, v: 2 },  // укра+инка (формы)

  { stem: /^языков(ая|ой|ую|ые|ых|ый|ым)$/i, v: 3 },  // языков+ая (удар на а, 3-я гласная)
  // числительные (время словами и обычные числа): «+» перед ударной гласной для Silero
  { stem: /^ноль$/i, v: 0 },
  { stem: /^ноля$/i, v: "last" },
  { stem: /^нулю$/i, v: "last" },
  { stem: /^один$/i, v: 1 },
  { stem: /^одна$/i, v: "last" },
  { stem: /^одного$/i, v: "last" },
  { stem: /^одному$/i, v: "last" },
  { stem: /^два$/i, v: "last" },
  { stem: /^две$/i, v: 0 },
  { stem: /^двух$/i, v: "last" },
  { stem: /^двум$/i, v: "last" },
  { stem: /^три$/i, v: 0 },
  { stem: /^трех$/i, v: "last" },
  { stem: /^трем$/i, v: "last" },
  { stem: /^четыре$/i, v: 1 },
  { stem: /^четырех$/i, v: 2 },
  { stem: /^четырем$/i, v: 2 },
  { stem: /^пять$/i, v: 0 },
  { stem: /^пяти$/i, v: "last" },
  { stem: /^шесть$/i, v: 0 },
  { stem: /^шести$/i, v: "last" },
  { stem: /^семь$/i, v: 0 },
  { stem: /^семи$/i, v: "last" },
  { stem: /^восемь$/i, v: 0 },
  { stem: /^восьми$/i, v: "last" },
  { stem: /^девять$/i, v: 0 },
  { stem: /^девяти$/i, v: "last" },
  { stem: /^десять$/i, v: 0 },
  { stem: /^одиннадцать$/i, v: 1 },
  { stem: /^двенадцать$/i, v: 1 },
  { stem: /^тринадцать$/i, v: 1 },
  { stem: /^четырнадцать$/i, v: 1 },
  { stem: /^пятнадцать$/i, v: 1 },
  { stem: /^шестнадцать$/i, v: 1 },
  { stem: /^семнадцать$/i, v: 1 },
  { stem: /^восемнадцать$/i, v: 2 },
  { stem: /^девятнадцать$/i, v: 2 },
  { stem: /^двенадцати$/i, v: 1 },
  { stem: /^тринадцати$/i, v: 1 },
  { stem: /^пятнадцати$/i, v: 1 },
  { stem: /^шестнадцати$/i, v: 1 },
  { stem: /^семнадцати$/i, v: 1 },
  { stem: /^восемнадцати$/i, v: 2 },
  { stem: /^девятнадцати$/i, v: 2 },
  { stem: /^двадцать$/i, v: 0 },
  { stem: /^тридцать$/i, v: 0 },
  { stem: /^сорок$/i, v: 0 },
  { stem: /^пятьдесят$/i, v: 2 },
  { stem: /^шестьдесят$/i, v: 2 },
  { stem: /^семьдесят$/i, v: 0 },
  { stem: /^восемьдесят$/i, v: 0 },
  { stem: /^девяносто$/i, v: 2 },
  { stem: /^двадцати$/i, v: 2 },
  { stem: /^тридцати$/i, v: 2 },
  { stem: /^сорока$/i, v: "last" },
  { stem: /^одной$/i, v: "last" },
  { stem: /^сорок$/i, v: 0 },
  { stem: /^сорока$/i, v: "last" },
  { stem: /^десяти$/i, v: "last" },
  { stem: /^одиннадцати$/i, v: 1 },
  { stem: /^двенадцати$/i, v: 2 },
  { stem: /^тринадцати$/i, v: 2 },
  { stem: /^четырнадцати$/i, v: 1 },
  { stem: /^пятнадцати$/i, v: 2 },
  { stem: /^шестнадцати$/i, v: 2 },
  { stem: /^семнадцати$/i, v: 2 },
  { stem: /^восемнадцати$/i, v: 2 },
  { stem: /^девятнадцати$/i, v: 2 },
];

// ---------- «ё» ----------
function matchCase(orig, repl) {
  if (orig && orig[0] === orig[0].toUpperCase() && orig[0] !== orig[0].toLowerCase()) {
    return repl[0].toUpperCase() + repl.slice(1);
  }
  return repl;
}

const YO = [
  [
    /(^|[^а-яё])(свекл)(а|ы|е|у|ой|ою|ам|ами|ах)(?![а-яё])/gi,
    (m, pre, stem, end) => pre + matchCase(stem, "свёкл") + end,
  ],
  [
    /(^|[^а-яё])(шофер)(а|у|ом|е|ы|ов|ам|ами|ах)?(?![а-яё])/gi,
    (m, pre, stem, end) => pre + matchCase(stem, "шофёр") + (end || ""),
  ],
];

function lower(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е");
}

function vowelPositions(word) {
  const out = [];
  for (let i = 0; i < word.length; i++) {
    if (VOWELS.includes(word[i].toLowerCase())) out.push(i);
  }
  return out;
}

// поставить «+» перед ударной гласной; v - номер гласной или "last"
function accent(word, v) {
  const pos = vowelPositions(word);
  if (!pos.length) return word;
  let i;
  if (v === "last") i = pos.length - 1;
  else i = Math.max(0, Math.min(Number(v) || 0, pos.length - 1));
  const at = pos[i];
  return word.slice(0, at) + "+" + word.slice(at);
}

// ближайшее сработавшее правило (чтобы «угольный стол» не зависел от «разрез» в начале фразы)
function pickVariant(entry, text, start, end) {
  let bestV = null;
  let bestD = Infinity;
  for (const r of entry.rules) {
    const flags = r.re.flags.includes("g") ? r.re.flags : r.re.flags + "g";
    const re = new RegExp(r.re.source, flags);
    let m;
    while ((m = re.exec(text))) {
      if (!m[0].length) {
        re.lastIndex++;
        continue;
      }
      const d = Math.min(Math.abs(m.index - end), Math.abs(start - (m.index + m[0].length)));
      if (d < bestD) {
        bestD = d;
        bestV = r.v;
      }
      if (re.lastIndex <= m.index) re.lastIndex = m.index + 1;
    }
  }
  if (bestV !== null && bestD <= NEAR) return bestV;
  return entry.def;
}

// одна словоформа: вернуть с «+» или null (не трогать)
function stressWord(rawWord, text, start, end) {
  const word = rawWord;
  const low = lower(word);
  for (const e of HOMO) {
    if (e.stem.test(low)) {
      const v = pickVariant(e, text, start, end);
      if (v === null || v === undefined) return null;
      return accent(word, v);
    }
  }
  for (const e of FIXED) {
    if (e.stem.test(low)) return accent(word, e.v);
  }
  return null;
}

// main: текст -> текст с «+» (только русские слова, пунктуация не меняется)
function apply(text) {
  let s = String(text || "");
  if (!s) return s;
  // «ё»: свекла -> свёкла, шофер -> шофёр
  for (const [re, to] of YO) s = s.replace(re, to);

  // разбираем по словам, сохраняя всё остальное
  let out = "";
  const re = /[А-Яа-яЁё-]+/g;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index;
    const end = start + m[0].length;
    out += s.slice(last, start);
    const raw = m[0];
    // уже размечено вручную или это дефисное слово - не трогаем
    const marked =
      raw.includes("+") || raw.includes("-")
        ? null
        : stressWord(s.slice(start, end), s, start, end);
    out += marked || raw;
    last = end;
  }
  out += s.slice(last);
  return out;
}

module.exports = { apply, accent };

// ---------- stress fix: apply==accent, HOMO additions ----------
var STRESS_EXTRA = {
  "хлопок": { stem: /^хлопок$/, rules: [ { re: /(растен|хлопчат|поле|урожай|хлопков|куст)/i, v: 0 } ], def: "last" },
  "кружки": { stem: /^кружк(и|а|е|у|ой|ою|ам|ами|ах)$/i, rules: [ { re: /(пив|налил|стакан|чашк|термос|кружк[аиу])/i, v: 0 } ], def: "last" },
  "ирис": { stem: /^ирис(а|у|ом|е|ы|ов)?$/i, rules: [ { re: /(конфет|ириск|сладк|жевательн|карамель)/i, v: 0 } ], def: 0 },
  "стрелки": { stem: /^стрелк(и|а|е|у|ой|ою|ам|ами|ах)$/i, rules: [ { re: /(часов|циферблат|врем|ход|секунд|минут|часов)/i, v: 0 } ], def: 0 },
  "полки": { stem: /^полк(и|а|е|у|ой|ою|ам|ами|ах)$/i, rules: [ { re: /(книжн|стеллаж|мебель|шкаф|хранен|пыль)/i, v: 0 } ], def: 0 },
  "хлопки": { stem: /^хлопк(и|а|е|у|ой|ою|ам|ами|ах)$/i, rules: [ { re: /(аплодисмент|в ладош|рукоплеск)/i, v: 0 } ], def: "last" }
};
function stressMark(word, sel) {
  if (!word) return "";
  var vp = (typeof vowelPositions === "function") ? vowelPositions(word) : [];
  if (sel === -1 || sel === null || sel === undefined) return word;
  var i = sel === "last" ? (vp.length ? vp[vp.length - 1] : -1) : Number(sel);
  if (i < 0 || vp.indexOf(i) < 0) return word;
  return word.slice(0, i) + "+" + word.slice(i);
}
function pickEntry(word) {
  var wl = String(word).toLowerCase();
  var e = STRESS_EXTRA[wl];
  if (e) return e;
  for (var i = 0; i < HOMO.length; i++) { if (HOMO[i] && HOMO[i].stem && HOMO[i].stem.test(wl)) return HOMO[i]; }
  return null;
}
function pickSel(entry, ctx) {
  if (!entry) return -1;
  var sel = -1, text = String(ctx || "");
  if (entry.rules) for (var i = 0; i < entry.rules.length; i++) { if (entry.rules[i].re && entry.rules[i].re.test(text)) { sel = entry.rules[i].v; break; } }
  if (sel === -1) sel = entry.def === null || entry.def === undefined ? -1 : (entry.def === "last" ? "last" : Number(entry.def));
  return sel;
}
function accent(word, text, start, end) {
  if (!word) return "";
  var entry = pickEntry(word);
  if (!entry) return word;
  var ctx = (text !== undefined && text !== null) ? String(text) : "";
  var sel = pickSel(entry, ctx);
  return stressMark(word, sel);
}
function apply(text) {
  if (!text) return "";
  var out = "", i = 0, len = text.length;
  while (i < len) {
    var ch = text[i];
    if (/[а-яё]/i.test(ch)) {
      var j = i;
      while (j < len && /[а-яё]/i.test(text[j])) j++;
      var word = text.slice(i, j);
      var pre = text.slice(Math.max(0, i - NEAR), i);
      var post = text.slice(j, Math.min(len, j + NEAR));
      out += accent(word, s, i, j);
      i = j;
    } else { out += ch; i++; }
  }
  return out;
}
module.exports = Object.assign({}, module.exports, { apply: apply, accent: accent });

function stressMarkO(word, sel) {
  if (!word) return "";
  var vp = (typeof vowelPositions === "function") ? vowelPositions(word) : [];
  if (sel === "last") { var li = vp.length ? vp[vp.length - 1] : -1; return li < 0 ? word : word.slice(0, li) + "+" + word.slice(li); }
  if (sel === -1 || sel === null || sel === undefined) return word;
  var i = vp[Number(sel)];
  return i === undefined ? word : word.slice(0, i) + "+" + word.slice(i);
}
function pickEntryO(word) {
  var wl = String(word).toLowerCase();
  var e = STRESS_EXTRA[wl];
  if (e) return e;
  for (var i = 0; i < HOMO.length; i++) { if (HOMO[i] && HOMO[i].stem && HOMO[i].stem.test(wl)) return HOMO[i]; }
  return null;
}
function pickSelO(entry, ctx, start, word) {
  if (!entry) return -1;
  var text = String(ctx || "");
  var pos = (typeof start === "number" && start >= 0) ? start : (word ? text.indexOf(String(word)) : 0);
  var bestSel = -1, bestD = Infinity;
  if (entry.rules) for (var i = 0; i < entry.rules.length; i++) { var re = entry.rules[i].re; if (!re) continue; var rg = new RegExp(re.source, "gi"); var m; while ((m = rg.exec(text))) { if (!m[0].length) { rg.lastIndex = m.index + 1; continue; } var d = Math.abs(m.index - pos); if (d <= NEAR && d < bestD) { bestD = d; bestSel = entry.rules[i].v; } } }
  if (bestSel !== -1) return bestSel;
  return entry.def === null || entry.def === undefined ? -1 : (entry.def === "last" ? "last" : Number(entry.def));
}
function accentO(word, text, start, end) {
  if (!word) return "";
  var lw = lower(word);
  // слово с «ё» уже ударное - плюс не ставим
  if (/ё/i.test(word)) {
    var yentry = pickEntryO(word);
    if (yentry) { var yctx = (text !== undefined && text !== null) ? String(text) : ""; return stressMarkO(word, pickSelO(yentry, yctx, start, word)); }
    return word;
  }
  var entry = pickEntryO(word);
  if (entry) { var ctx2 = (text !== undefined && text !== null) ? String(text) : ""; return stressMarkO(word, pickSelO(entry, ctx2, start, word)); }
  // FIXED (е/ё-словарь и числительные) - подключён к финальному движку
  for (var fi = 0; fi < FIXED.length; fi++) {
    var f = FIXED[fi];
    if (f && f.stem && f.stem.test(lw)) {
      var fpos = vowelPositions(word);
      if (!fpos.length) return word;
      var fi2;
      if (f.v === "last") fi2 = fpos.length - 1;
      else fi2 = Math.max(0, Math.min(Number(f.v) || 0, fpos.length - 1));
      return word.slice(0, fpos[fi2]) + "+" + word.slice(fpos[fi2]);
    }
  }
  return word;
}
function applyO(text) {
  if (!text) return "";
  // «ё»: свекла -> свёкла, шофер -> шофёр (как в старом apply; ё уже ударная, + не нужен)
  for (const y of YO) text = text.replace(y[0], y[1]);
  var out = "", i = 0, len = text.length;
  while (i < len) {
    var ch = text[i];
    if (/[а-яё]/i.test(ch)) {
      var j = i;
      while (j < len && /[а-яё]/i.test(text[j])) j++;
      var word = text.slice(i, j);
      var pre = text.slice(Math.max(0, i - 45), i);
      var post = text.slice(j, Math.min(len, j + 45));
      var ctx = pre + " " + word + " " + post;
      out += accentO(word, ctx, i, j);
      i = j;
    } else { out += ch; i++; }
  }
  return out;
}
module.exports = Object.assign({}, module.exports, { apply: applyO, accent: accentO });


