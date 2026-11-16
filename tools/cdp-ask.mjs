// cdp-ask.mjs "<вопрос>" — задать вопрос в окне и дождаться ответа
const first = process.argv[2] || "";
const PORT = /^\d+$/.test(first) ? Number(first) : 9223;
const question = /^\d+$/.test(first) ? process.argv[3] || "Привет" : first || "Привет";
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));

let ws;
let seq = 0;
const pending = new Map();
await new Promise((resolve, reject) => {
  ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.onopen = resolve;
  ws.onerror = reject;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m.result);
      pending.delete(m.id);
    }
  };
});
function cmd(method, params) {
  const id = ++seq;
  return new Promise((r) => {
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expr) {
  const r = await cmd("Runtime.evaluate", { expression: expr, returnByValue: true });
  return r?.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await ev(`(() => {
  const i = document.getElementById('input');
  i.value = ${JSON.stringify(question)};
  i.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('send').click();
  return true;
})()`);

const t0 = Date.now();
let last = "";
let stable = 0;
while (Date.now() - t0 < 180000) {
  await sleep(700);
  const busy = await ev("document.getElementById('send').disabled");
  const now = await ev("[...document.querySelectorAll('.msg.bot')].map(e=>e.textContent).join('|')");
  if (now !== last) {
    last = now;
    stable = 0;
  } else stable++;
  if (!busy && stable >= 2) break;
}
console.log(last || "(нет ответа)");
ws.close();
