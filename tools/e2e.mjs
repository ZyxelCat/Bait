// e2e.mjs — полная проверка готового окна: берём порты из состояния, дёргаем прокси с инструментом, выходим
const PORT = 9223;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
if (!page) throw new Error("окно не найдено");

function ev(expr, awaitPromise = false) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise } }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== 1) return;
      ws.close();
      resolve(m.result?.result?.value);
    };
    ws.onerror = () => reject(new Error("ws error"));
  });
}

const state = JSON.parse(await ev("window.bait.getState().then(s => JSON.stringify(s))", true));
console.log(`состояние: step=${state.step}, движок=${state.port}, прокси=${state.proxyPort}`);

const tools = [
  { type: "function", function: { name: "crypto_prices", description: "Курсы криптовалют", parameters: { type: "object", properties: { coins: { type: "array", items: { type: "string" } } }, required: [] } } },
];

const t0 = Date.now();
const r = await fetch(`http://127.0.0.1:${state.proxyPort}/v1/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model: "qwen3-1.7b",
    stream: true,
    tools,
    messages: [
      { role: "system", content: "Ты Байт. Вызывай инструменты сразу." },
      { role: "user", content: "Курс биткоина?" },
    ],
  }),
  signal: AbortSignal.timeout(120000),
});
const text = await r.text();
const called = /"tool_calls"/.test(text);
console.log(`запрос через прокси: http=${r.status}, tool_calls=${called}, ${Date.now() - t0} мс`);
console.log("  " + text.slice(0, 180).replace(/\n/g, " "));

await ev("document.getElementById('quit').click()");
console.log("нажал Выход");
