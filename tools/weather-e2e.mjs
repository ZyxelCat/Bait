// weather-e2e.mjs — проверка погоды в живом окне Байта (CDP 9223)
const PORT = 9223;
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

function ev(expr, awaitPromise = false) {
  const id = ++seq;
  return new Promise((r) => {
    pending.set(id, (res) => r(res?.result?.value ?? res?.exceptionDetails?.text));
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise } }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(text) {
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
    const textNow = await ev("[...document.querySelectorAll('.msg.bot')].map(e=>e.textContent).join('\\n---\\n')");
    if (textNow !== last) {
      last = textNow;
      stable = 0;
    } else stable++;
    if (!busy && stable >= 2) break;
  }
  return { text: last, ms: Date.now() - t0 };
}

const out = [];
for (const q of ["погода в Казани", "Москва", "погода", "что там на улице"]) {
  const r = await ask(q);
  out.push(`=== ${q} (${Math.round(r.ms / 1000)} с)\n${r.text.split("---").pop().trim()}`);
}
const file = "C:/BaitDev/dl/weather-e2e.txt";
(await import("node:fs")).writeFileSync(file, out.join("\n\n"), "utf8");
console.log("готово, см. " + file);
ws.close();
