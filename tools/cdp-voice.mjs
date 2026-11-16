// cdp-voice.mjs — проверка голосовых функций из окна
const PORT = Number(process.argv[2] || 9223);
const mode = process.argv[3] || "listen";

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
function ev(expr, awaitPromise = false) {
  const id = ++seq;
  return new Promise((r) => {
    pending.set(id, (res) => r(res?.result?.value ?? res?.exceptionDetails?.text ?? res?.result?.description));
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise } }));
  });
}

if (mode === "listen") {
  const t0 = Date.now();
  const r = await ev("window.bait.voiceListen()", true);
  console.log("listen:", JSON.stringify(r), `${Date.now() - t0} мс`);
} else if (mode === "speak") {
  const text = process.argv[4] || "Проверка озвучки Байта.";
  const r = await ev(`window.bait.voiceSpeak(${JSON.stringify(text)})`, true);
  console.log("speak:", JSON.stringify(r));
  await new Promise((r) => setTimeout(r, 4000));
  console.log("состояние:", await ev("document.getElementById('state').textContent"));
} else if (mode === "click") {
  const r = await ev("(() => { document.getElementById('mic').click(); return 'clicked'; })()");
  console.log(r);
  await new Promise((r) => setTimeout(r, 3000));
  console.log("кнопка:", await ev("document.getElementById('mic').textContent"));
  await new Promise((r) => setTimeout(r, 12000));
  console.log("кнопка после:", await ev("document.getElementById('mic').textContent"));
  console.log("поле:", await ev("document.getElementById('input').value"));
  console.log("сообщения:", await ev("[...document.querySelectorAll('.msg')].map(e=>e.textContent.slice(0,80)).join(' | ')"));
}

ws.close();
