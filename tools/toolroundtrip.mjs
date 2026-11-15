// toolroundtrip.mjs — два запроса подряд: вызов инструмента, затем продолжение с результатом
const base = process.argv[2] || "http://127.0.0.1:11446";

const tools = [
  {
    type: "function",
    function: {
      name: "get_time",
      description: "Текущая дата и время",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
];

async function post(body) {
  const r = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  const calls = [];
  let content = "";
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const p = line.slice(5).trim();
    if (!p || p === "[DONE]") continue;
    let j;
    try { j = JSON.parse(p); } catch { continue; }
    const d = j.choices?.[0]?.delta || {};
    if (d.content) content += d.content;
    for (const tc of d.tool_calls || []) if (tc.function?.name) calls.push({ name: tc.function.name, args: tc.function.arguments });
  }
  return { status: r.status, calls, content, raw: raw.slice(0, 200) };
}

console.log("--- 1) вопрос с инструментом");
const r1 = await post({
  model: "qwen3-1.7b",
  stream: true,
  tools,
  messages: [
    { role: "system", content: "Ты Байт. Вызывай инструменты сразу." },
    { role: "user", content: "Который час?" },
  ],
});
console.log(JSON.stringify(r1, null, 1).slice(0, 500));

console.log("\n--- 2) продолжение с результатом инструмента");
const r2 = await post({
  model: "qwen3-1.7b",
  stream: true,
  tools,
  messages: [
    { role: "system", content: "Ты Байт. Вызывай инструменты сразу." },
    { role: "user", content: "Который час?" },
    { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "get_time", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "call_1", content: "суббота, 14 ноября 2026 г., 13:26" },
  ],
});
console.log(JSON.stringify(r2, null, 1).slice(0, 500));
