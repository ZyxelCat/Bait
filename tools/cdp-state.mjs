// cdp-state.mjs — прочитать состояние шапки и прогресс-бара
const PORT = Number(process.argv[2] || 9223);
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
if (!page) throw new Error("окно не найдено");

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

const out = {};
out.state = await ev("document.getElementById('state').textContent");
out.progressVisible = await ev("getComputedStyle(document.getElementById('progress')).display");
out.bar = await ev("document.getElementById('pbar').style.width");
out.msg = await ev("document.getElementById('pmsg').textContent");
out.speed = await ev("document.getElementById('pspeed').textContent");
out.sendDisabled = await ev("document.getElementById('send').disabled");
console.log(JSON.stringify(out, null, 1));
ws.close();
