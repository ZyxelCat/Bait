// cdp-click.mjs — настоящий клик (с user gesture) по кнопке радио в последнем сообщении
// node tools/cdp-click.mjs 9223 <индекс кнопки 0..6>
const PORT = Number(process.argv[2] || 9223);
const arg = process.argv[3] || "0";
const findExpr = /^\d+$/.test(arg)
  ? `(() => { const box = [...document.querySelectorAll('.msg.bot .actions')].pop(); return box.querySelectorAll('button')[${Number(arg)}]; })()`
  : `document.querySelector(${JSON.stringify(arg)})`;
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
function cmd(method, params) {
  const id = ++seq;
  return new Promise((r) => {
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
await cmd("Runtime.enable", {});
const r = await cmd("Runtime.evaluate", {
  expression: `(() => {
    const b = ${findExpr};
    if (!b) return { err: "кнопка не найдена" };
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label: b.textContent.trim() };
  })()`,
  returnByValue: true,
});
const pos = r.result.value;
if (pos.err) {
  console.log(pos.err);
  process.exit(1);
}
console.log("кнопка:", pos.label, "в", pos.x, pos.y);
await cmd("Input.dispatchMouseEvent", { type: "mousePressed", x: pos.x, y: pos.y, button: "left", clickCount: 1 });
await cmd("Input.dispatchMouseEvent", { type: "mouseReleased", x: pos.x, y: pos.y, button: "left", clickCount: 1 });
await new Promise((r) => setTimeout(r, 1500));
const st = await cmd("Runtime.evaluate", { expression: "JSON.stringify(window.baitRadioState())", returnByValue: true });
console.log(st.result.value);
ws.close();
