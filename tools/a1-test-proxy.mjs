// a1-test-proxy.mjs - проверка НАШЕГО прокси поверх llama-server (SSE)
// node a1-test-proxy.mjs [http://127.0.0.1:11436]
const BASE = process.argv[2] || "http://127.0.0.1:11436";
const MODEL = process.env.BAIT_MODEL || "qwen3-1.7b";

const tools = [
  { type: "function", function: { name: "crypto_prices", description: "Текущие курсы криптовалют в долларах", parameters: { type: "object", properties: { coins: { type: "array", items: { type: "string" } } }, required: [] } } },
  { type: "function", function: { name: "univer_sheet", description: "Создать Excel-таблицу из заголовков и строк", parameters: { type: "object", properties: { name: { type: "string" }, headers: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: { type: "string" } } } }, required: ["name", "headers", "rows"] } } },
  { type: "function", function: { name: "bite_search", description: "Найти строки в памяти и настройках Байта", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
];

const cases = [
  { need: "crypto_prices", text: "Сколько сейчас стоит биткоин и эфир?" },
  { need: "univer_sheet", text: "Сделай таблицу расходов: хлеб 50, молоко 70" },
  { need: "bite_search", text: "Найди в памяти, какой порт у прокси" },
  { need: "none", text: "Привет, как дела?" },
];

const SYSTEM = "Ты — Байт, локальный помощник. Отвечай по-русски, коротко. Если нужен инструмент — вызывай его.";

async function models() {
  const r = await fetch(`${BASE}/v1/models`, { signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  return (j.data || []).map((m) => m.id).join(", ");
}

async function ask(text, withTools) {
  const body = {
    model: MODEL,
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: text }],
    stream: true,
    temperature: 0.3,
  };
  if (withTools) body.tools = tools;
  const t0 = Date.now();
  const r = await fetch(`${BASE}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  const raw = await r.text();
  const calls = [];
  let content = "";
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    let j;
    try { j = JSON.parse(payload); } catch { continue; }
    const d = j.choices?.[0]?.delta || {};
    if (d.content) content += d.content;
    for (const tc of d.tool_calls || []) {
      if (tc.function?.name) calls.push({ name: tc.function.name, args: tc.function.arguments });
    }
  }
  return { http: r.status, ms: Date.now() - t0, calls, content: content.slice(0, 200), rawHead: raw.slice(0, 200) };
}

console.log("models: " + (await models().catch((e) => "FAIL " + e)));
let pass = 0, total = 0;
for (const c of cases) {
  const res = await ask(c.text, c.need !== "none");
  total++;
  const got = res.calls[0]?.name || "none";
  const ok = c.need === "none" ? got === "none" : got === c.need;
  if (ok) pass++;
  console.log(`\n--- ${ok ? "PASS" : "FAIL"} | ждали: ${c.need} | получили: ${got}`);
  console.log(`    ${c.text}`);
  console.log(`    http ${res.http}, ${res.ms} ms`);
  if (res.calls.length) console.log("    calls: " + JSON.stringify(res.calls).slice(0, 400));
  if (res.content) console.log("    text: " + res.content.replace(/\n/g, " "));
  if (res.http !== 200) console.log("    RAW: " + res.rawHead);
}
console.log(`\nИТОГО через прокси: ${pass}/${total}`);
