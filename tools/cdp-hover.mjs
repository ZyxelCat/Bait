// проверка :hover у кнопки — настоящий mouseMoved через CDP + скриншот элемента
import { writeFileSync } from "node:fs";

const PORT = Number(process.argv[2] || 9223);
const SEL = process.argv[3] || "#mic";
const OUT = process.argv[4] || "hover.png";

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

const call = (method, params = {}) =>
  new Promise((r) => {
    const id = ++seq;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });

const rect = await call("Runtime.evaluate", {
  expression: `(() => { const r = document.querySelector(${JSON.stringify(SEL)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`,
  returnByValue: true,
});
const pt = rect.result.value;
await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, button: "none", buttons: 0, clickCount: 0 });
await new Promise((r) => setTimeout(r, 120));
await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y, button: "none", buttons: 0, clickCount: 0 });
await new Promise((r) => setTimeout(r, 500));
const style = await call("Runtime.evaluate", {
  expression: `(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(SEL)})); return { bg: s.backgroundColor, color: s.color, border: s.borderColor, hovered: document.querySelector(${JSON.stringify(SEL)}).matches(':hover') }; })()`,
  returnByValue: true,
});
console.log(JSON.stringify(style.result.value));

const shot = await call("Page.captureScreenshot", { format: "png" });
writeFileSync(OUT, Buffer.from(shot.data, "base64"));
console.log("saved", OUT);
ws.close();
