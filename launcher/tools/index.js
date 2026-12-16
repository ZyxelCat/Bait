// Инструменты Байта для своего агентного цикла (пока немного, расширяем по мере надобности)
const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const os = require("os");

// ---------- вспомогательное ----------
function fetchText(url, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, { timeout: timeoutMs, headers: { "User-Agent": "Bait/0.1" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return resolve(fetchText(next, timeoutMs));
      }
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(data));
    });
    req.on("timeout", () => {
      req.destroy(new Error("таймаут сети"));
    });
    req.on("error", reject);
  });
}

function fetchJson(url, timeoutMs) {
  return fetchText(url, timeoutMs).then((t) => JSON.parse(t));
}

// перевод заголовков новостей на русский (бесплатные сервисы без ключей)
async function translateRu(text) {
  const s = String(text || "").trim();
  if (!s) return s;
  // если текст уже по-русски — не трогаем
  if ((s.match(/[а-яё]/gi) || []).length > s.length * 0.3) return s;
  const q = s.slice(0, 480);
  // 1) MyMemory
  try {
    const raw = await fetchText(
      "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(q) + "&langpair=en|ru",
      12000,
    );
    const j = JSON.parse(raw);
    const out = (j && j.responseData && j.responseData.translatedText) || "";
    if (out && !/MYMEMORY WARNING|QUERY LENGTH LIMIT|NO QUERY/i.test(out)) return out.trim();
  } catch {}
  // 2) Google (бесплатный endpoint)
  try {
    const raw = await fetchText(
      "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=" + encodeURIComponent(q),
      12000,
    );
    const j = JSON.parse(raw);
    const out = (j && j[0] ? j[0] : []).map((p) => (p && p[0]) || "").join("").trim();
    if (out) return out;
  } catch {}
  return s;
}

function walk(dir, out = [], depth = 0) {
  if (depth > 3 || out.length > 300) return out;
  let items = [];
  try {
    items = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const it of items) {
    const p = path.join(dir, it.name);
    if (it.isDirectory()) {
      if (/node_modules|\.git|logs|backup|engine|models|dl/.test(it.name)) continue;
      walk(p, out, depth + 1);
    } else if (/\.(md|txt|jsonc?|mjs|js|ts|ps1|py)$/i.test(it.name)) {
      out.push(p);
    }
  }
  return out;
}

// ---------- инструменты ----------
const univer = require("./univer");
const jokes = require("./jokes");
const weather = require("./weather");
const calc = require("./calc");
const recipes = require("./recipes");

// ---------- крипта: курсы ----------
// Популярные монеты: имя или тикер запроса -> тикер для CryptoCompare.
const COIN_SYM = {
  bitcoin: "BTC", btc: "BTC",
  ethereum: "ETH", eth: "ETH",
  binancecoin: "BNB", bnb: "BNB", binance: "BNB",
  solana: "SOL", sol: "SOL",
  "the-open-network": "TON", ton: "TON", toncoin: "TON",
  arbitrum: "ARB", arb: "ARB",
  optimism: "OP", op: "OP",
  "matic-network": "MATIC", matic: "MATIC",
  "polygon-ecosystem-token": "POL", pol: "POL",
  cardano: "ADA", ada: "ADA",
  ripple: "XRP", xrp: "XRP",
  dogecoin: "DOGE", doge: "DOGE",
  "shiba-inu": "SHIB", shib: "SHIB",
  polkadot: "DOT", dot: "DOT",
  "avalanche-2": "AVAX", avax: "AVAX",
  chainlink: "LINK", link: "LINK",
  litecoin: "LTC", ltc: "LTC",
  monero: "XMR", xmr: "XMR",
  tron: "TRX", trx: "TRX",
  tether: "USDT", usdt: "USDT",
  "usd-coin": "USDC", usdc: "USDC",
  near: "NEAR", atom: "ATOM", cosmos: "ATOM",
  uniswap: "UNI", uni: "UNI", aave: "AAVE",
  "bitcoin-cash": "BCH", bch: "BCH",
  "ethereum-classic": "ETC", etc: "ETC",
  sui: "SUI", aptos: "APT", apt: "APT",
  "injective-protocol": "INJ", inj: "INJ",
  celestia: "TIA", tia: "TIA", pepe: "PEPE",
  dogwifcoin: "WIF", wif: "WIF", bonk: "BONK",
  filecoin: "FIL", fil: "FIL",
  "internet-computer": "ICP", icp: "ICP",
  "hedera-hashgraph": "HBAR", hedera: "HBAR", hbar: "HBAR",
  algorand: "ALGO", algo: "ALGO", vechain: "VET", vet: "VET",
  tezos: "XTZ", xtz: "XTZ", eos: "EOS", flow: "FLOW",
  "the-sandbox": "SAND", sand: "SAND",
};

const COIN_NAME = {
  BTC: "Bitcoin", ETH: "Ethereum", BNB: "BNB", SOL: "Solana", TON: "Toncoin",
  ARB: "Arbitrum", OP: "Optimism", MATIC: "Polygon", POL: "Polygon", ADA: "Cardano",
  XRP: "XRP", DOGE: "Dogecoin", SHIB: "Shiba Inu", DOT: "Polkadot", AVAX: "Avalanche",
  LINK: "Chainlink", LTC: "Litecoin", XMR: "Monero", TRX: "TRON", USDT: "Tether",
  USDC: "USD Coin", NEAR: "NEAR", ATOM: "Cosmos", UNI: "Uniswap", AAVE: "Aave",
  BCH: "Bitcoin Cash", ETC: "Ethereum Classic", SUI: "Sui", APT: "Aptos",
  INJ: "Injective", TIA: "Celestia", PEPE: "Pepe", WIF: "dogwifhat", BONK: "Bonk",
  FIL: "Filecoin", ICP: "Internet Computer", HBAR: "Hedera", ALGO: "Algorand",
  VET: "VeChain", XTZ: "Tezos", EOS: "EOS", FLOW: "Flow", SAND: "The Sandbox",
};

function coinSymbol(q) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return "";
  if (COIN_SYM[s]) return COIN_SYM[s];
  if (/^[a-z0-9]{1,12}$/.test(s)) return s.toUpperCase();
  return "";
}

function fmtUsd(v) {
  const n = Number(v);
  if (!isFinite(n)) return String(v);
  if (n >= 100) return n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("ru-RU", { maximumFractionDigits: 4 });
  return n.toLocaleString("ru-RU", { maximumFractionDigits: 6 });
}

async function fearGreedLine() {
  try {
    const f = await fetchJson("https://api.alternative.me/fng/");
    const item = f.data && f.data[0];
    if (item) return `Индекс страха и жадности: ${item.value} (${item.value_classification})`;
  } catch {}
  return "";
}

// CryptoCompare без ключа больше не отвечает (401), поэтому цены берём у CoinGecko.
// «почём монета APT?», «сколько стоит биткоин», «курс ton» -> «apt», «bitcoin», «ton»
const COIN_STOP = new Set([
  "почём", "почем", "цена", "цены", "цену", "цена", "курс", "курсы", "сколько", "стоит", "стоят",
  "стоимость", "монета", "монеты", "монету", "монет", "коин", "коина", "coin", "coins", "price",
  "cost", "now", "сейчас", "за", "в", "usd", "доллар", "долларов", "доллара", "рублей", "рубль",
  "the", "of", "мне", "скажи", "покажи", "какая", "какой", "каков", "по", "чём", "чем",
]);

// русские названия монет -> тикер/имя для карты
const RU_COIN = {
  биткоин: "bitcoin", биткоина: "bitcoin", биткойн: "bitcoin", биткойна: "bitcoin", бтс: "btc",
  эфириум: "ethereum", эфириума: "ethereum", эфир: "ethereum", эфира: "ethereum", эфиреум: "ethereum",
  солана: "solana", соланы: "solana", соль: "sol",
  тон: "ton", тона: "ton", тонкоин: "toncoin", тонкоина: "toncoin",
  кардано: "cardano", рипл: "xrp", рипла: "xrp", догикоин: "doge", догикоина: "doge",
  доджкоин: "doge", полкадот: "dot", полкадота: "dot", аваланч: "avax", чейнлинк: "link",
  лайткоин: "ltc", лайткоина: "ltc", монеро: "xmr", трон: "trx", трона: "trx",
  тезер: "usdt", тезера: "usdt", юсдт: "usdt", юсдси: "usdc", юсдкойн: "usdc",
  космос: "atom", атом: "atom", атома: "atom", юнисвап: "uni", ааве: "aave",
  аптос: "aptos", аптоса: "aptos", суи: "sui", селестия: "tia", пепе: "pepe",
  филкоин: "fil", файлкоин: "fil", хедera: "hbar", хедера: "hbar", алгоритм: "algo",
  вечейн: "vet", тезос: "xtz", песочница: "sand",
};

function coinQuery(q) {
  const raw = String(q || "").trim().toLowerCase();
  if (!raw) return "";
  const words = raw.replace(/[?!.,:;()«»"'`]+/g, " ").split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !COIN_STOP.has(w));
  const list = kept.length ? kept : words;
  const s = list.join(" ");
  if (RU_COIN[s]) return RU_COIN[s];
  for (const w of list) {
    if (RU_COIN[w]) return RU_COIN[w];
  }
  return s || raw;
}

function coinIdFromMap(q) {
  const s = coinQuery(q);
  if (!s) return "";
  // сначала — встроенная карта популярных монет (чтобы TON не превратился в AT&T)
  const sym = coinSymbol(s);
  if (sym) {
    const keys = Object.keys(COIN_SYM).filter((k) => COIN_SYM[k] === sym);
    const dashed = keys.find((k) => /-/.test(k));
    if (dashed) return dashed;
    const long = keys.find((k) => k.length > 3);
    if (long) return long;
  }
  // имя как есть (bitcoin, ethereum, aptos)
  if (COIN_SYM[s] === undefined && /^[a-z0-9-]{2,40}$/.test(s)) return s; // уже id
  return "";
}

async function coinList(ctx) {
  const dir = (ctx && ctx.dataRoot) || os.tmpdir();
  const file = path.join(dir, "coingecko-coins.json");
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    if (j && Array.isArray(j.list) && Date.now() - (j.time || 0) < 7 * 24 * 3600 * 1000) return j.list;
  } catch {}
  const list = await fetchJson("https://api.coingecko.com/api/v3/coins/list", 30000);
  if (!Array.isArray(list)) throw new Error("список монет пришёл не в том формате");
  try {
    fs.writeFileSync(file, JSON.stringify({ time: Date.now(), list }), "utf8");
  } catch {}
  return list;
}

function resolveCoin(q, list) {
  const s = coinQuery(q);
  if (!s) return null;
  // сначала — встроенная карта популярных монет (чтобы TON не превратился в AT&T)
  const mapped = coinIdFromMap(s);
  if (mapped) {
    const hit = list && list.find((c) => c.id === mapped);
    const sym = coinSymbol(s) || (hit ? String(hit.symbol || "").toUpperCase() : "");
    return {
      id: mapped,
      sym,
      name: COIN_NAME[sym] || (hit ? hit.name : "") || mapped,
    };
  }
  if (list && list.length) {
    let hit = list.find((c) => c.id === s) || list.find((c) => c.name.toLowerCase() === s);
    if (!hit) {
      const sym = coinSymbol(s);
      const bySym = list.filter((c) => c.symbol.toLowerCase() === s || (sym && c.symbol.toUpperCase() === sym));
      if (bySym.length) {
        const known = bySym.find((c) => Object.prototype.hasOwnProperty.call(COIN_SYM, c.id));
        hit = known || bySym[0];
      }
    }
    if (hit) return { id: hit.id, sym: String(hit.symbol || "").toUpperCase(), name: hit.name };
  }
  if (!mapped) return null;
  const sym = coinSymbol(s);
  return { id: mapped, sym, name: COIN_NAME[sym] || mapped };
}

// CoinGecko по id монет
async function pricesCoinGecko(items) {
  if (!items.length) return {};
  const ids = items.map((x) => x.id).join(",");
  const j = await fetchJson(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`,
    20000,
  );
  const out = {};
  for (const it of items) {
    const v = j[it.id];
    if (!v || !Number.isFinite(Number(v.usd))) continue;
    out[it.id] = { price: Number(v.usd), change: Number(v.usd_24h_change) };
  }
  return out;
}

// Резерв: CoinPaprika (CoinGecko часто отвечает 429 «превышен лимит»)
async function pricesCoinPaprika(items) {
  const out = {};
  for (const it of items) {
    try {
      const q = it.sym || it.name || it.id;
      const s = await fetchJson(
        `https://api.coinpaprika.com/v1/search/?q=${encodeURIComponent(q)}&c=currencies&limit=10`,
        15000,
      );
      const arr = Array.isArray(s) ? s : (s && s.currencies) || [];
      const want = String(it.sym || "").toUpperCase();
      const hit = arr.find((x) => String(x.symbol || "").toUpperCase() === want) || arr[0];
      if (!hit) continue;
      const t = await fetchJson(`https://api.coinpaprika.com/v1/tickers/${hit.id}?quotes=USD`, 15000);
      const usd = t && t.quotes && t.quotes.USD;
      if (!usd || !Number.isFinite(Number(usd.price))) continue;
      out[it.id] = { price: Number(usd.price), change: Number(usd.percent_change_24h) };
    } catch {}
  }
  return out;
}

const TOOLS = [
  {
    name: "get_time",
    description: "Текущая дата и время на компьютере пользователя",
    parameters: { type: "object", properties: {}, required: [] },
    run: async () => {
      const d = new Date();
      return d.toLocaleString("ru-RU", { dateStyle: "full", timeStyle: "short" });
    },
  },
  {
    name: "bite_search",
    description: "Найти строки в памяти и настройках Байта (MEMORY.md, memory/, конфиги, плагины)",
    parameters: { type: "object", properties: { query: { type: "string", description: "слова через пробел" } }, required: ["query"] },
    run: async ({ query }, ctx) => {
      const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) return "пустой запрос";
      const root = ctx.dataRoot;
      const hits = [];
      for (const file of walk(root)) {
        let text = "";
        try {
          text = fs.readFileSync(file, "utf8");
        } catch {
          continue;
        }
        if (text.length > 400000) continue;
        text.split(/\r?\n/).forEach((line, i) => {
          const low = line.toLowerCase();
          if (words.every((w) => low.includes(w)) && line.trim()) {
            hits.push(`${path.relative(root, file)}:${i + 1}: ${line.trim()}`);
          }
        });
        if (hits.length >= 12) break;
      }
      return hits.length ? hits.slice(0, 12).join("\n") : "ничего не найдено";
    },
  },
  {
    name: "crypto_prices",
    description:
      "Текущие курсы криптовалют в долларах (цена и изменение за сутки). Принимает тикеры и названия любых монет: ARB, TON, PEPE, bitcoin, arbitrum, apt. Понимает и разговорные фразы: «почём монета APT», «сколько стоит Aptos», «курс тона». Если просят топ монет («топ 10 монет», «цены на топ 50») — передай top: число от 2 до 100. Индекс страха и жадности добавляется только если просят именно индекс. Вызывай один раз — инструмент уже возвращает готовые числа, повторный вызов не нужен.",
    parameters: {
      type: "object",
      properties: {
        coins: {
          type: "array",
          items: { type: "string" },
          description: "монеты тикерами или названиями, например [\"bitcoin\",\"ethereum\",\"bnb\",\"sol\",\"ton\"]",
        },
        top: {
          type: "number",
          description: "сколько монет из топа по капитализации показать (2–100), например 10, 20, 50",
        },
        fear_greed: {
          type: "boolean",
          description: "true — дополнительно индекс страха и жадности (только если просят индекс)",
        },
      },
      required: [],
    },
    run: async ({ coins, top, fear_greed }, ctx) => {
      const wantFg = !!fear_greed;
      if (Number(top) >= 2) {
        const n = Math.max(2, Math.min(100, Math.round(Number(top))));
        const rows = await pricesTop(n);
        const lines = rows.map(
          (c, i) =>
            `${i + 1}. **${c.name} (${c.sym})**: ${fmtUsd(c.price)} USD` +
            (Number.isFinite(c.change) ? ` (${c.change > 0 ? "+" : ""}${Number(c.change).toFixed(2)}% за сутки)` : ""),
        );
        if (wantFg) {
          const fg = await fearGreedLine();
          if (fg) lines.push(fg);
        }
        return lines.length ? lines.join("\n") : "не удалось получить топ монет";
      }
      const asked = Array.isArray(coins) && coins.length ? coins : ["bitcoin", "ethereum", "bnb", "sol", "ton"];
      const errors = [];
      let list = [];
      try {
        list = await coinList(ctx);
      } catch (e) {
        errors.push("список монет: " + (e.message || e));
      }

      const resolved = [];
      const unknown = [];
      for (const q of asked) {
        const c = resolveCoin(q, list);
        if (!c) {
          unknown.push(String(q));
          continue;
        }
        if (!resolved.some((x) => x.id === c.id)) resolved.push(c);
      }

      let prices = {};
      if (resolved.length) {
        try {
          prices = await pricesCoinGecko(resolved);
        } catch (e) {
          errors.push("цены: " + (e.message || e));
        }
        const missing = resolved.filter((c) => !prices[c.id]);
        if (missing.length) {
          try {
            const alt = await pricesCoinPaprika(missing);
            for (const k of Object.keys(alt)) if (!prices[k]) prices[k] = alt[k];
          } catch (e) {
            errors.push("резервные цены: " + (e.message || e));
          }
        }
      }

      const lines = [];
      for (const c of resolved) {
        const p = prices[c.id];
        if (!p) continue;
        const label = c.name && c.sym ? `**${c.name} (${c.sym})**` : `**${c.name || c.sym || c.id}**`;
        const ch = Number.isFinite(p.change) ? ` (${p.change > 0 ? "+" : ""}${p.change.toFixed(2)}% за сутки)` : "";
        lines.push(`${label}: ${fmtUsd(p.price)} USD${ch}`);
      }
      const noPrice = resolved.filter((c) => !prices[c.id]).map((c) => c.sym || c.name || c.id);
      if (noPrice.length) lines.push("Нет данных по: " + noPrice.join(", "));
      if (unknown.length) lines.push("Не нашёл монету: " + unknown.join(", ") + " — проверь тикер");
      if (!lines.length) {
        lines.push("не удалось получить курсы" + (errors.length ? " (" + errors.join("; ") + ")" : ""));
      }
      if (wantFg) {
        const fg = await fearGreedLine();
        if (fg) lines.push(fg);
      }
      return lines.join("\n");
    },
  },
  {
    name: "calc",
    description:
      "Калькулятор: точные вычисления. Поддерживает + - * / ^, скобки, проценты («10% от 200», «200 + 10%»), корень. Передай выражение строкой, например «2932-2150», «(1250*3+18)/4», «10% от 200». Возвращает готовый ответ — бери число из него и не считай в уме.",
    parameters: {
      type: "object",
      properties: {
        expression: { type: "string", description: "пример, например 2932-2150" },
      },
      required: ["expression"],
    },
    run: async ({ expression }) => {
      const answer = calc.solve(String(expression || ""));
      return answer || "не понял пример — передай числа и знаки, например 2932-2150";
    },
  },
  {
    name: "joke",
    description:
      "Свежий русский анекдот из готовой базы (около 500 штук, повторов нет). Вызывай, когда просят анекдот или шутку. Верни анекдот из результата ДОСЛОВНО, ничего не добавляй и не переписывай.",
    parameters: {
      type: "object",
      properties: {
        count: { type: "number", description: "сколько анекдотов нужно, от 1 до 5 (по умолчанию 1)" },
        topic: { type: "string", description: "тема, если просят анекдот про кого-то (например «Штирлиц», «тёща»)" },
      },
      required: [],
    },
    run: async ({ count, topic }) => {
      // в фоне докладываем свежие с сайтов, ответ не ждёт
      try {
        jokes.refreshIfStale();
      } catch {}
      return jokes.nextJokes(count, topic);
    },
  },
  {
    name: "crypto_news",
    description: "Последние новости криптовалют с крупных сайтов (заголовки по-русски)",
    parameters: { type: "object", properties: { limit: { type: "number" } }, required: [] },
    run: async ({ limit }) => {
      const feeds = [
        "https://cointelegraph.com/rss",
        "https://www.coindesk.com/arc/outboundfeeds/rss/",
        "https://decrypt.co/feed",
      ];
      // 15 новостей: ищем среди них ежедневный дайджест «Вот что произошло…»
      const want = 15;
      const items = [];
      for (const feed of feeds) {
        try {
          const xml = await fetchText(feed, 15000);
          const blocks = xml.split(/<item[\s>]/).slice(1);
          for (const b of blocks) {
            const title = (b.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/) || [])[1] || "";
            const link = ((b.match(/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/) || [])[1] || "").trim();
            const date = (b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "";
            if (title && link) {
              items.push({ title: title.replace(/&amp;/g, "&").trim(), link: link.trim(), date });
            }
          }
        } catch {}
        if (items.length >= want * 2) break;
      }
      if (!items.length) return "новости недоступны";
      const picked = items.slice(0, want);
      // переводим заголовки на русский, чтобы ответ и озвучка были по-русски
      const titles = await Promise.all(picked.map((n) => translateRu(n.title)));
      // заголовок сразу делаем ссылкой (markdown): в ответе не будет длинных адресов
      return picked
        .map((n, i) => {
          const t = String(titles[i] || n.title).replace(/[[\]]/g, "").trim();
          return `${i + 1}. [${t}](${n.link})`;
        })
        .join("\n");
    },
  },
  {
    name: "weather",
    description:
      "Погода в городе: температура и ощущаемая, влажность, ветер, осадки (есть ли и в какое время), фаза луны, рассвет и закат. Город можно не передавать — тогда берётся последний, о котором спрашивали. Если города ещё нет, вернётся просьба уточнить город — тогда спроси у пользователя, в каком городе нужна погода.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string", description: "город, например «Казань», «Москва», «Лондон»" },
      },
      required: [],
    },
    run: async (args, ctx) => weather.run(args || {}, ctx),
  },
  {
    name: "recipes",
    description:
      "Сборник рецептур: 12 кухонь (русская, азиатская, греческая, узбекская, грузинская, армянская, японская, европейская, французская, малазийская, вьетнамская, корейская) по 100 блюд. Умеет: 1) топ N блюд кухни — передай cuisine и top; 2) подобрать рецепты из продуктов, которые есть — передай ingredients строкой «курица, рис, лук»; 3) полный рецепт блюда — передай dish. Категория (первое, второе, десерт, напиток) — необязательный параметр category. Верни результат инструмента дословно, ничего не переписывай.",
    parameters: {
      type: "object",
      properties: {
        cuisine: { type: "string", description: "кухня: русская, японская, греческая, узбекская, грузинская, армянская, азиатская, европейская, французская, малазийская, вьетнамская, корейская" },
        top: { type: "number", description: "сколько блюд показать, например 50 или 100" },
        category: { type: "string", description: "первое, второе, десерт или напиток" },
        ingredients: { type: "string", description: "продукты, которые есть, через запятую: «курица, рис, лук, морковь»" },
        dish: { type: "string", description: "название блюда для полного рецепта, например «борщ»" },
      },
      required: [],
    },
    run: async (args) => recipes.run(args || {}),
  },
  ...univer.TOOLS,
];

function schemas() {
  return TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
}

async function run(name, args, ctx) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return `инструмент ${name} не найден`;
  try {
    return await tool.run(args || {}, ctx);
  } catch (e) {
    return `ошибка инструмента ${name}: ${e.message}`;
  }
}

// похоже ли сообщение на вопрос о цене монеты («почём APT», «курс тона»)
function isCoinQuery(text) {
  const t = String(text || "");
  if (!/(почём|почем|цена|цены|цену|курс|сколько\s+стоит|стоимость)/i.test(t)) return false;
  const q = coinQuery(t);
  if (!q) return false;
  if (COIN_SYM[q]) return true;
  if (RU_COIN[q]) return true;
  if (/^[a-z0-9]{2,12}$/.test(q)) return true;
  return Object.keys(COIN_SYM).some((k) => k === q || (q.length > 3 && k.startsWith(q)));
}

// Топ N монет по капитализации: CoinGecko /coins/markets, при лимите — CoinPaprika
async function pricesTop(n) {
  const count = Math.max(2, Math.min(100, Math.round(Number(n) || 10)));
  try {
    const j = await fetchJson(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${count}&page=1&price_change_percentage=24h`,
      25000,
    );
    if (Array.isArray(j) && j.length) {
      return j.slice(0, count).map((c, i) => ({
        rank: i + 1,
        name: c.name || c.id,
        sym: String(c.symbol || "").toUpperCase(),
        price: Number(c.current_price),
        change: Number(c.price_change_percentage_24h),
      }));
    }
  } catch {}
  try {
    const t = await fetchJson("https://api.coinpaprika.com/v1/tickers?quotes=USD", 30000);
    if (Array.isArray(t)) {
      return t
        .filter((c) => Number(c.rank) > 0 && c.quotes && c.quotes.USD && Number.isFinite(Number(c.quotes.USD.price)))
        .sort((a, b) => Number(a.rank) - Number(b.rank))
        .slice(0, count)
        .map((c, i) => ({
          rank: i + 1,
          name: c.name || c.id,
          sym: String(c.symbol || "").toUpperCase(),
          price: Number(c.quotes.USD.price),
          change: Number(c.quotes.USD.percent_change_24h),
        }));
    }
  } catch {}
  return [];
}

// «топ 10 монет», «цены на топ 50», «top 20 coins» -> число
function parseTopRequest(text) {
  const t = String(text || "").toLowerCase();
  if (!/(топ|top|рейтинг|крупнейш)/.test(t)) return 0;
  const m =
    t.match(/(?:топ|top)[\s\-–—:]*(\d{1,3})/) ||
    t.match(/(?:топ|top)[^0-9]{0,20}(\d{1,3})/) ||
    t.match(/(\d{1,3})\s*(?:монет|coins|coin)/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  if (!n || n < 2 || n > 100) return 0;
  return n;
}

module.exports = {
  TOOLS,
  schemas,
  run,
  isCoinQuery,
  parseTopRequest,
  solveMath: calc.solve,
  isMathQuestion: calc.looksLikeMath,
  isWeatherQuestion: weather.isWeatherQuestion,
  weatherCityFromText: weather.cityFromText,
  isCityAnswer: weather.isCityAnswer,
  weatherLastCity: weather.lastCity,
  weatherAskCity: weather.askCity,
  weatherAwaitingCity: weather.awaitingCity,
  parseRecipeRequest: (text) => recipes.parseRequest(text),
  recipes,
};
