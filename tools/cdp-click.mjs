// cdp-click.mjs <selector> — нажать элемент в окне Байта через CDP
const PORT = process.argv[2] || 9223;
const SEL = process.argv[3] || "#restart";
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
if (!page) throw new Error("страница не найдена");

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: `document.querySelector('${SEL}').click(); 'clicked ${SEL}'`, returnByValue: true } }));
const out = await new Promise((res) => {
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id === 1) res(m.result?.result?.value ?? m.result?.exceptionDetails?.text ?? "?");
  };
});
console.log(out);
ws.close();
