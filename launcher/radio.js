// radio.js — радиостанции Байта: список, стили, разбор команды из чата/голоса.
// Все потоки проверены: mp3/aac (Chromium играет без плагинов).
const STATIONS = [
  // поп
  { id: "europa", name: "Европа Плюс", genre: "поп", url: "https://ep128.hostingradio.ru:8030/ep128" },
  { id: "rusradio", name: "Русское радио", genre: "поп", url: "https://rusradio.hostingradio.ru/rusradio96.aacp" },
  { id: "dfm", name: "DFM", genre: "поп", url: "https://dfm.hostingradio.ru/dfm96.aacp" },
  { id: "capital", name: "Capital FM (Лондон)", genre: "поп", foreign: true, url: "https://media-ssl.musicradio.com/CapitalMP3" },
  { id: "nika", name: "Ника FM (Калуга)", genre: "поп", url: "https://radio.nikatv.ru/;.mp4" },
  { id: "heart", name: "Heart London", genre: "поп", foreign: true, url: "https://media-ssl.musicradio.com/HeartLondonMP3" },

  // русские
  { id: "dorozhnoe", name: "Дорожное радио", genre: "русские", url: "https://dorognoe.hostingradio.ru:8000/radio" },
  { id: "retro", name: "Ретро FM", genre: "ретро", url: "https://retroserver.streamr.ru:8043/retro256.mp3" },
  { id: "chanson", name: "Радио Шансон", genre: "шансон", url: "https://chanson.hostingradio.ru:8041/chanson128.mp3" },

  // рок (русский)
  { id: "nashe", name: "Наше радио", genre: "рок", url: "https://nashe1.hostingradio.ru/nashe-128.mp3" },
  { id: "record-rock", name: "Radio Record: Рок", genre: "рок", url: "https://radiorecord.hostingradio.ru/rock96.aacp" },
  { id: "maximum", name: "Maximum", genre: "рок", url: "http://maximum.hostingradio.ru/maximum128.mp3" },
  { id: "rockfm", name: "Rock FM", genre: "рок", url: "http://nashe1.hostingradio.ru/rock-128.mp3" },
  { id: "ultra", name: "Радио Ultra", genre: "рок", url: "https://nashe2.hostingradio.ru/ultra-128.mp3" },
  { id: "iskatel", name: "Радио Искатель", genre: "рок", url: "http://iskatel.hostingradio.ru:8015/iskatel-128.mp3" },
  { id: "zaycev-rock", name: "Zaycev.FM New Rock", genre: "рок", url: "https://abs.zaycev.fm/rock128k" },
  { id: "nasheclassic", name: "НАШЕ Классик Рок", genre: "рок", url: "https://nashe1.hostingradio.ru/nasheclassic.mp3" },
  { id: "101-rock", name: "101.ru: Rock", genre: "рок", url: "https://pub0101.101.ru/stream/pro/aac/64/69" },
  { id: "101-rock-ru", name: "101.ru: Русский рок", genre: "рок", url: "https://pub0101.101.ru/stream/pro/aac/64/42" },

  // зарубежный рок
  { id: "paradise", name: "Radio Paradise", genre: "рок зарубежный", foreign: true, url: "https://stream.radioparadise.com/mp3-128" },
  { id: "planetrock", name: "Planet Rock (UK)", genre: "рок зарубежный", foreign: true, url: "https://stream-mz.hellorayo.co.uk/planetrock.aac?direct=true&aw_0_1st.playerid=BMUK_Airable&aw_0_1st.skey=6778249992" },
  { id: "klos", name: "95.5 KLOS (USA)", genre: "рок зарубежный", foreign: true, url: "https://playerservices.streamtheworld.com/api/livestream-redirect/KLOSFM.mp3" },
  { id: "rock181", name: "181.fm Rock (USA)", genre: "рок зарубежный", foreign: true, url: "https://listen.181fm.com/181-rock_128k.mp3" },
  { id: "rockantenne", name: "Rock Antenne (Germany)", genre: "рок зарубежный", foreign: true, url: "https://stream.rockantenne.de/rockantenne/stream/mp3" },
  { id: "cr109", name: "Classic Rock 109 (Canada)", genre: "рок зарубежный", foreign: true, url: "https://broadcast.classicrock109.com/cr109" },
  { id: "crflorida", name: "Classical Rock Florida HD (USA)", genre: "рок зарубежный", foreign: true, url: "https://streaming.live365.com/a06375" },
  { id: "bbc6", name: "BBC Radio 6 Music (UK)", genre: "рок зарубежный", foreign: true, url: "https://as-hls-ww-live.akamaized.net/pool_81827798/live/ww/bbc_6music/bbc_6music.isml/bbc_6music-audio%3d128000.norewind.m3u8" },
  { id: "choc", name: "CHOC 88.7 (Квебек)", genre: "рок зарубежный", foreign: true, url: "https://stream2.statsradio.com:8110/stream" },
  { id: "krac-rock", name: "KracRadio Rock (Монреаль)", genre: "рок зарубежный", foreign: true, url: "https://stream.kracradio.com/listen/rock/radio.mp3" },
  { id: "stingray-cr", name: "Stingray Classic Rock (Монреаль)", genre: "рок зарубежный", foreign: true, url: "https://lotus.stingray.com/manifest/ose-101ads-montreal/samsungtvplus/master.m3u8" },
  { id: "paradise-mellow", name: "Radio Paradise Mellow", genre: "чилл", foreign: true, url: "https://stream.radioparadise.com/mellow-128" },

  // джаз
  { id: "jazz", name: "Радио Джаз", genre: "джаз", url: "https://jazz.streamr.ru/jazz-128.mp3" },
  { id: "smooth", name: "Smooth London", genre: "джаз", foreign: true, url: "https://media-ssl.musicradio.com/SmoothLondonMP3" },
  { id: "jazzradio", name: "Jazz Radio (Швейцария)", genre: "джаз", foreign: true, url: "https://jazzradio.ice.infomaniak.ch/jazzradio-high.mp3" },

  // электронная
  { id: "record-club", name: "Record Club", genre: "электронная", url: "https://radiorecord.hostingradio.ru/club96.aacp" },
  { id: "record-deep", name: "Record Deep", genre: "электронная", url: "https://radiorecord.hostingradio.ru/deep96.aacp" },
  { id: "record-techno", name: "Record Techno", genre: "электронная", url: "https://radiorecord.hostingradio.ru/techno96.aacp" },
  { id: "record-goa", name: "Record Goa / Psy", genre: "электронная", url: "https://radiorecord.hostingradio.ru/goa96.aacp" },
  { id: "record-trap", name: "Record Trap", genre: "электронная", url: "https://radiorecord.hostingradio.ru/trap96.aacp" },
  { id: "record-mix", name: "Record Mix", genre: "электронная", url: "https://radiorecord.hostingradio.ru/mix96.aacp" },

  // рэп
  { id: "record-rap", name: "Record Rap", genre: "рэп", url: "https://radiorecord.hostingradio.ru/rap96.aacp" },

  // классика
  { id: "classicfm", name: "Classic FM", genre: "классика", foreign: true, url: "https://media-ssl.musicradio.com/ClassicFMMP3" },
  { id: "klassik", name: "Klassik Radio", genre: "классика", foreign: true, url: "https://stream.klassikradio.de/live/mp3-192" },

  // разговор
  { id: "lbc", name: "LBC London", genre: "разговор", foreign: true, url: "https://media-ssl.musicradio.com/LBCLondonMP3" },
];

// порядок стилей в меню
const GENRES = ["поп", "русские", "рок", "рок зарубежный", "джаз", "электронная", "ретро", "шансон", "рэп", "классика", "чилл", "разговор", "зарубежные"];

function list(genre) {
  const all = STATIONS.map((s) => ({ id: s.id, name: s.name, genre: s.genre, foreign: !!s.foreign, url: s.url }));
  if (!genre) return all;
  const g = String(genre).toLowerCase();
  return all.filter((s) => (g === "зарубежные" ? !!s.foreign : s.genre === g));
}

function byId(id) {
  return STATIONS.find((s) => s.id === id) || null;
}

function byGenre(genre) {
  const g = String(genre || "").toLowerCase();
  if (g === "зарубежные") return STATIONS.find((s) => s.foreign) || null;
  const same = STATIONS.filter((s) => s.genre === g);
  if (!same.length) return null;
  return same[Math.floor(Math.random() * same.length)];
}

// циклическое переключение внутри жанра по id текущей станции (fallback на первую/последнюю)
var genreNavIdx = {};
function nextInGenre(genre, dir, currentId) {
  const g = String(genre || "").toLowerCase();
  const same = STATIONS.filter((s) => (g === "зарубежные" ? !!s.foreign : s.genre === g)).map((s) => s.id);
  if (!same.length) { const b = byGenre(genre); return b ? b.id : null; }
  let i = same.indexOf(currentId);
  if (i < 0) return dir >= 0 ? same[0] : same[same.length - 1];
  const n = (i + (dir >= 0 ? 1 : -1) + same.length) % same.length;
  genreNavIdx[g] = n;
  return same[n];
}

// соседняя станция по общему списку
function neighbour(id, dir) {
  const i = STATIONS.findIndex((s) => s.id === id);
  if (i < 0) return STATIONS[0];
  const n = (i + (dir >= 0 ? 1 : -1) + STATIONS.length) % STATIONS.length;
  return STATIONS[n];
}

// ---------- разбор команды ----------
const GENRE_WORDS = [
  { genre: "рок зарубежный", re: /(зарубежн|иностранн|английск|буржуйн|американск).*(рок|rock)|(рок|rock).*(зарубежн|иностранн|английск|буржуйн|американск)/ },
  { genre: "рок", re: /(рок|rock|металл)/ },
  { genre: "джаз", re: /(джаз|jazz|блюз|соул|soul)/ },
  { genre: "поп", re: /(поп-?музык|попсу|поп|popular)/ },
  { genre: "электронная", re: /(электрон|клубн|танцев|хаус|техно|транс|dance|club|electronic)/ },
  { genre: "ретро", re: /(ретро|восьмидесят|девяност|80-?х|90-?х)/ },
  { genre: "шансон", re: /(шансон|блатн)/ },
  { genre: "рэп", re: /(рэп|рэпа|хип-?хоп|hip-?hop|rap)/ },
  { genre: "классика", re: /(классик|классическ)/ },
  { genre: "чилл", re: /(чилл|chill|релакс|relax|спокойн|медитац|lounge)/ },
  { genre: "разговор", re: /(разговор|новост|ток-?шоу|talk)/ },
  { genre: "зарубежные", re: /(зарубежн|иностранн|заграничн|английск|буржуйн)/ },
  { genre: "русские", re: /(русск|отечественн)/ },
];

// как станцию называют в речи
const STATION_WORDS = [
  { id: "europa", re: /(европа|европу|европе)/ },
  { id: "rusradio", re: /(русское радио|русского радио|русскому радио)/ },
  { id: "dfm", re: /(dfm|ди-эф-эм|дфм)/ },
  { id: "dorozhnoe", re: /(дорожное|дорожному|дорожного)/ },
  { id: "nashe", re: /(наше радио|нашего радио)/ },
  { id: "retro", re: /(ретро)/ },
  { id: "chanson", re: /(шансон)/ },
  { id: "record-rock", re: /(рекорд рок|record рок|рок рекорд|record rock|rock record)/ },
  { id: "record-rap", re: /(рекорд рэп|record рэп|record rap|рекорд рэп)/ },
  { id: "record-club", re: /(рекорд клуб|record club|record клуб)/ },
  // просто «радио рекорд» / «radio record» — общий поток Record Mix
  { id: "record-mix", re: /(радио рекорд|radio record|рекорд|record)/ },
  { id: "maximum", re: /(maximum|максимум|максимума|максимуме)/ },
  { id: "rockfm", re: /(rock ?fm|рок ?фм)/ },
  { id: "ultra", re: /(ultra|ультра)/ },
  { id: "iskatel", re: /(искател)/ },
  { id: "zaycev-rock", re: /(zaycev|зайцев|зaйцев)/ },
  { id: "nasheclassic", re: /(наше классик|nashe classic)/ },
  { id: "101-rock-ru", re: /(русский рок)/ },
  { id: "101-rock", re: /(101 ?(ru|рок|rock)|сто один|101)/ },
  { id: "planetrock", re: /(planet ?rock|планет ?рок)/ },
  { id: "klos", re: /(klos|клос)/ },
  { id: "rock181", re: /(181)/ },
  { id: "rockantenne", re: /(rock ?antenne|рок ?антенн)/ },
  { id: "cr109", re: /(109)/ },
  { id: "nika", re: /(ника ?fm|ника ?фм|ника)/ },
  { id: "bbc6", re: /(bbc ?6|би-?би-?си ?6|six music|6 music)/ },
  { id: "choc", re: /(choc|чок)/ },
  { id: "krac-rock", re: /(krac|крак)/ },
  { id: "stingray-cr", re: /(stingray|стингрей)/ },
  { id: "jazz", re: /(радио джаз|джаз радио)/ },
  { id: "classicfm", re: /(classic fm|классик фм)/ },
  { id: "capital", re: /(capital|капитал)/ },
  { id: "heart", re: /(heart|харт)/ },
  { id: "lbc", re: /(lbc|лбс)/ },
  { id: "paradise", re: /(paradise|парадайз|рай)/ },
];

function parseCommand(text) {
  const raw = String(text || "");
  let t = raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[!?.,;:…«»"']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;

  // английская речь после распознавания: stop/next/back/louder/quieter/radio
  t = t
    .replace(/\bstop\b/g, "стоп")
    .replace(/\bnext\b/g, "дальше")
    .replace(/\bback\b/g, "назад")
    .replace(/\bprevious\b/g, "предыдущая")
    .replace(/\blouder\b/g, "громче")
    .replace(/\bquieter\b/g, "тише")
    .replace(/\bvolume up\b/g, "громче")
    .replace(/\bvolume down\b/g, "тише")
    .replace(/\bplay radio\b/g, "включи радио")
    .replace(/\bradio\b/g, "радио")
    .replace(/\bplay\b/g, "включи")
    .replace(/\bmusic\b/g, "музыка")
    .replace(/\s+/g, " ")
    .trim();

  const radioWord = /(радио|станц|музык|эфир|плеер|волн)/.test(t);
  const onWord = /(включ|вруб|поставь|запусти|играй|врубай|хочу послушать|послушать)/.test(t);
  const offWord = /(выключ|отключ|останов|стоп|хватит|прекрат|замолч|тишина)/.test(t);

  // «стоп» одним словом — тоже выключает радио
  if (/^(стоп|стоп радио|выключи|выключи радио|останови|останови радио|хватит|прекрати)$/.test(t)) {
    return { action: "stop" };
  }
  if (offWord && radioWord) return { action: "stop" };

  if (/(громче|погромче|громкость выше|прибавь громк|увеличь громк|сделай громче)/.test(t)) return { action: "louder" };
  if (/(тише|потише|громкость ниже|убавь громк|уменьши громк|сделай тише|тихо сделай)/.test(t)) return { action: "quieter" };
  if (/^(продолжай|продолжи|продолжить|resume)$/.test(t)) return { action: "resume" };

  // «дальше» и «назад» одним словом — переключение станции
  if (/^(дальше|следующая|следующую|следующее|вперед|вперёд)$/.test(t)) return { action: "next" };
  if (/^(назад|обратно|предыдущая|предыдущую)$/.test(t)) return { action: "prev" };
  if (/^(верни|переключи|поставь)\s+(назад|обратно|предыдущую)$/.test(t)) return { action: "prev" };
  if (/^(верни|переключи|поставь)\s+(дальше|следующую|вперед|вперёд)$/.test(t)) return { action: "next" };
  if (/(следующ|другую станц|другое радио)/.test(t) && !/жанр/.test(t)) return { action: "next" };
  if ((/предыдущ/.test(t) && !/жанр/.test(t)) || (/назад/.test(t) && /станц|радио|переключ/.test(t))) return { action: "prev" };

  // по названию станции
  for (const s of STATION_WORDS) {
    if (s.re.test(t) && (onWord || radioWord)) return { action: "play", stationId: s.id };
  }

  // по стилю
  for (const g of GENRE_WORDS) {
    if (g.re.test(t) && (onWord || radioWord || /(дальше|назад|следующ[а-я]*|предыдущ[а-я]*)/.test(t))) {
      const dir = /(дальше|вперёд|вперед|следующ[а-я]*)/.test(t) ? 1 : /(назад|предыдущ[а-я]*)/.test(t) ? -1 : 0;
      return { action: "play", genre: g.genre, step: dir };
    }
  }

  // «включи радио <неизвестное>»: не делаем вид, что поняли, и не включаем последнюю
  if ((onWord || radioWord) && /радио/.test(t)) {
    const junk = new Set([
      "включи", "включ", "включить", "включай", "радио", "станция", "станцию", "станции", "станций",
      "музыка", "музыку", "эфир", "плеер", "поставь", "запусти", "играй", "давай", "мне", "пожалуйста",
      "хочу", "послушать", "на", "в", "во", "и", "а", "с", "со", "у", "что-нибудь", "что", "нибудь",
    ]);
    const rest = t.split(" ").filter((w) => w && !junk.has(w));
    if (rest.length) return { action: "unknown", name: rest.join(" ") };
  }

  // просто «включи радио» — последняя станция
  if (onWord && /(радио|музык|эфир|плеер|послушать)/.test(t)) return { action: "play" };
  if (/^(радио|музыка)\b/.test(t) && /(включ|играй|давай)/.test(t)) return { action: "play" };

  return null;
}

module.exports = { STATIONS, GENRES, list, byId, byGenre, nextInGenre, neighbour, parseCommand };
