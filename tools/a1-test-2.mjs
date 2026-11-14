// a1-test-2.mjs - продолжение после инструмента + большой system-промпт (как у Байта)
const BASE = process.argv[2] || "http://127.0.0.1:11436";

const tools = [
  { type: "function", function: { name: "crypto_prices", description: "Текущие курсы криптовалют", parameters: { type: "object", properties: { coins: { type: "array", items: { type: "string" } } }, required: [] } } },
];

// примерно как MEMORY.md + правила: ~6 КБ
const BIG_SYSTEM =
  "Ты — Байт, локальный помощник. Отвечай ТОЛЬКО по-русски, коротко и по делу. Не выдумывай факты.\n" +
  "ПАМЯТЬ:\n" +
  Array.from({ length: 60 }, (_, i) => `- правило ${i + 1}: инструменты вызываются сразу, без описания вызова текстом; числа пиши цифрами; пустая ячейка лучше выдумки`).join("\n");

async function post(body) {
  const t0 = Date.now();
  const r = await fetch(`${BASE}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(240000),
  });
  const raw = await r.text();
  const calls = [];
  let content = "";
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const p = line.slice(5).trim();
    if (!p || p === "[DONE]") continue;
    let j; try { j = JSON.parse(p); } catch { continue; }
    const d = j.choices?.[0]?.delta || {};
    if (d.content) content += d.content;
    for (const tc of d.tool_calls || []) if (tc.function?.name) calls.push(tc.function.name);
  }
  if (!content && !calls.length) {
    // не SSE — значит прокси ответил JSON-ошибкой
    content = raw.slice(0, 300);
  }
  return { ms: Date.now() - t0, calls, content: content.replace(/\n/g, " ").slice(0, 300), http: r.status };
}

// 1) продолжение после результата инструмента: ждём текст, а не новый вызов
const multi = await post({
  model: "qwen3-1.7b",
  stream: true,
  tools,
  messages: [
    { role: "system", content: BIG_SYSTEM },
    { role: "user", content: "Сколько стоит биткоин?" },
    { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "crypto_prices", arguments: "{\"coins\":[\"bitcoin\"]}" } }] },
    { role: "tool", tool_call_id: "call_1", content: "bitcoin: 96 400 USD, +1,2% за сутки" },
  ],
});
console.log(`\n--- продолжение после инструмента: http=${multi.http} ${multi.ms} ms calls=${JSON.stringify(multi.calls)}`);
console.log("    ответ: " + multi.content);

// 2) большой system (6 КБ) + обычный вопрос, без инструментов
const big = await post({
  model: "qwen3-1.7b",
  stream: true,
  messages: [
    { role: "system", content: BIG_SYSTEM },
    { role: "user", content: "Напомни в двух словах, что ты умеешь." },
  ],
});
console.log(`\n--- большой промпт: http=${big.http} ${big.ms} ms`);
console.log("    ответ: " + big.content);

// 3) повторный вопрос — проверяем кэш промпта (должно быть заметно быстрее)
const again = await post({
  model: "qwen3-1.7b",
  stream: true,
  messages: [
    { role: "system", content: BIG_SYSTEM },
    { role: "user", content: "И ещё раз, коротко." },
  ],
});
console.log(`\n--- повтор с тем же system: http=${again.http} ${again.ms} ms`);
console.log("    ответ: " + again.content);
