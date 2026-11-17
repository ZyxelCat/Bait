// cdp-eval.mjs — выполнить выражение в окне Байта и напечатать результат
// запуск: node tools\cdp-eval.mjs 9223 "document.title"
import { readFileSync } from "node:fs";

const PORT = Number(process.argv[2] || 9223);
let EXPR = process.argv[3] || "1";
if (EXPR.startsWith("@")) EXPR = readFileSync(EXPR.slice(1), "utf8");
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
const res = await new Promise((r) => {
  const id = ++seq;
  pending.set(id, r);
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: EXPR, returnByValue: true, awaitPromise: true } }));
});
console.log(JSON.stringify(res?.result?.value ?? res?.exceptionDetails?.text ?? res, null, 1));
ws.close();
