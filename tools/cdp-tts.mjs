// cdp-tts.mjs — включить озвучку, задать вопрос, проверить состояние
const PORT = Number(process.argv[2] || 9223);
const q = process.argv[3] || "Скажи коротко: который час?";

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
function ev(expr, awaitPromise = false) {
  const id = ++seq;
  return new Promise((r) => {
    pending.set(id, (res) => r(res?.result?.value ?? res?.exceptionDetails?.text));
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise } }));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("озвучка была:", await ev("(() => document.getElementById('tts').classList.contains('on'))()"));
await ev("document.getElementById('tts').click()");
await sleep(500);
console.log("после клика:", await ev("(() => document.getElementById('tts').classList.contains('on'))()"));

await ev(`(() => {
  const i = document.getElementById('input');
  i.value = ${JSON.stringify(q)};
  i.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('send').click();
  return true;
})()`);

let spoken = false;
const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  await sleep(700);
  const st = await ev("document.getElementById('state').textContent");
  if (st === "говорю…") spoken = true;
  const busy = await ev("document.getElementById('send').disabled");
  if (!busy && Date.now() - t0 > 4000 && st !== "говорю…") break;
}
console.log("увидели «говорю…»:", spoken);
console.log("ответ:", await ev("[...document.querySelectorAll('.msg.bot')].map(e=>e.textContent).join(' | ').slice(0,300)"));
ws.close();
