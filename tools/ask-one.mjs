// ask-one.mjs — отправить одну фразу в окно Байта и вернуть последний ответ
const PORT = 9223;
const text = process.argv.slice(2).join(" ") || "привет";
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
if (!page) throw new Error("окно Байта не найдено");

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

function ev(expr) {
  const id = ++seq;
  return new Promise((r) => {
    pending.set(id, (res) => r(res?.result?.value ?? res?.exceptionDetails?.text));
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true } }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await ev(`(() => {
  const i = document.getElementById('input');
  i.value = ${JSON.stringify(text)};
  i.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('send').click();
  return true;
})()`);

const t0 = Date.now();
let last = "";
let stable = 0;
while (Date.now() - t0 < 120000) {
  await sleep(600);
  const busy = await ev("document.getElementById('send').disabled");
  const now = await ev("[...document.querySelectorAll('.msg.bot')].map(e=>e.textContent).join('\\n---\\n')");
  if (now !== last) {
    last = now;
    stable = 0;
  } else stable++;
  if (!busy && stable >= 2) break;
}
console.log(`(${Math.round((Date.now() - t0) / 1000)} c)`);
console.log(last.split("---").pop().trim());
ws.close();
