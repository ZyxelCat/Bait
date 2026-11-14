// a1-test.mjs - проверка llama-server: health + вызов инструментов (tool-calls)
// Запуск: node a1-test.mjs [http://127.0.0.1:11435]
const BASE = process.argv[2] || "http://127.0.0.1:11435";
const MODEL = process.env.BAIT_MODEL || "qwen3-1.7b";

const tools = [
  {
    type: "function",
    function: {
      name: "crypto_prices",
      description: "Текущие курсы криптовалют в долларах",
      parameters: {
        type: "object",
        properties: { coins: { type: "array", items: { type: "string" } } },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "univer_sheet",
      description: "Создать Excel-таблицу из заголовков и строк",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          headers: { type: "array", items: { type: "string" } },
          rows: { type: "array", items: { type: "array", items: { type: "string" } } },
        },
        required: ["name", "headers", "rows"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bite_search",
      description: "Найти строки в памяти и настройках Байта",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },
];

const cases = [
  { need: "crypto_prices", text: "Сколько сейчас стоит биткоин и эфир?" },
  { need: "univer_sheet", text: "Сделай таблицу расходов: хлеб 50, молоко 70, итог посчитай" },
  { need: "bite_search", text: "Найди в памяти, какой у меня порт прокси" },
  { need: "none", text: "Привет, как дела?" },
];

const SYSTEM =
  "Ты — Байт, локальный помощник. Отвечай по-русски, коротко. Если нужен инструмент — вызывай его, не описывай вызов текстом.";

async function health() {
  const t0 = Date.now();
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) });
      const j = await r.json();
      if (j.status === "ok" || r.ok) return { ok: true, ms: Date.now() - t0 };
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { ok: false, ms: Date.now() - t0 };
}

async function ask(text) {
  const body = {
    model: MODEL,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: text },
    ],
    tools,
    tool_choice: "auto",
    temperature: 0.3,
    max_tokens: 300,
    stream: false,
  };
  const t0 = Date.now();
  const r = await fetch(`${BASE}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  const raw = await r.text();
  let j = null;
  try { j = JSON.parse(raw); } catch {}
  const ms = Date.now() - t0;
  const msg = j?.choices?.[0]?.message || {};
  const calls = msg.tool_calls || [];
  return {
    http: r.status,
    ms,
    calls: calls.map((c) => ({ name: c.function?.name, args: c.function?.arguments })),
    content: (msg.content || "").slice(0, 200),
    raw: j ? undefined : raw.slice(0, 300),
  };
}

const h = await health();
console.log(`health: ${h.ok ? "ok" : "FAIL"} (${h.ms} ms)`);
if (!h.ok) process.exit(1);

let pass = 0, total = 0;
for (const c of cases) {
  const res = await ask(c.text);
  total++;
  const got = res.calls[0]?.name || "none";
  const ok = c.need === "none" ? got === "none" : got === c.need;
  if (ok) pass++;
  console.log("\n--- " + (ok ? "PASS" : "FAIL") + " | ждали: " + c.need + " | получили: " + got);
  console.log("    вопрос: " + c.text);
  console.log("    http " + res.http + ", " + res.ms + " ms");
  if (res.calls.length) console.log("    args: " + JSON.stringify(res.calls).slice(0, 300));
  if (res.content) console.log("    text: " + res.content.replace(/\n/g, " "));
  if (res.raw) console.log("    RAW: " + res.raw);
}
console.log(`\nИТОГО tool-calls: ${pass}/${total}`);
