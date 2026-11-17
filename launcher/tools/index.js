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
        return resolve(fetchText(res.headers.location, timeoutMs));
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
    description: "Текущие курсы криптовалют в долларах и индекс страха и жадности",
    parameters: {
      type: "object",
      properties: { coins: { type: "array", items: { type: "string" }, description: "например bitcoin, ethereum" } },
      required: [],
    },
    run: async ({ coins }) => {
      const ids = (coins && coins.length ? coins : ["bitcoin", "ethereum", "solana"]).join(",");
      try {
        const j = await fetchJson(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`);
        const lines = Object.entries(j).map(([id, v]) => {
          const ch = typeof v.usd_24h_change === "number" ? ` (${v.usd_24h_change.toFixed(2)}% за сутки)` : "";
          return `${id}: ${v.usd} USD${ch}`;
        });
        let fg = "";
        try {
          const f = await fetchJson("https://api.alternative.me/fng/");
          const item = f.data && f.data[0];
          if (item) fg = `\nИндекс страха и жадности: ${item.value} (${item.value_classification})`;
        } catch {}
        return lines.join("\n") + fg;
      } catch (e) {
        return "не удалось получить курсы: " + e.message;
      }
    },
  },
  {
    name: "crypto_news",
    description: "Последние новости криптовалют с крупных сайтов",
    parameters: { type: "object", properties: { limit: { type: "number" } }, required: [] },
    run: async ({ limit }) => {
      const feeds = [
        "https://cointelegraph.com/rss",
        "https://www.coindesk.com/arc/outboundfeeds/rss/",
        "https://decrypt.co/feed",
      ];
      const want = Math.min(Number(limit) || 6, 12);
      const items = [];
      for (const feed of feeds) {
        try {
          const xml = await fetchText(feed, 15000);
          const blocks = xml.split(/<item[\s>]/).slice(1);
          for (const b of blocks) {
            const title = (b.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/) || [])[1] || "";
            const link = (b.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "";
            const date = (b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "";
            if (title && link) {
              items.push({ title: title.replace(/&amp;/g, "&").trim(), link: link.trim(), date });
            }
          }
        } catch {}
        if (items.length >= want * 2) break;
      }
      if (!items.length) return "новости недоступны";
      return items
        .slice(0, want)
        .map((n, i) => `${i + 1}. ${n.title} (${n.link})`)
        .join("\n");
    },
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

module.exports = { TOOLS, schemas, run };
