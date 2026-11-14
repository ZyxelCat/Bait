// cdp-check.mjs — читает DOM окна Байта через CDP (проверка, что UI видит состояние)
const PORT = process.argv[2] || 9223;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error("страница не найдена в CDP");
}

function evalIn(wsUrl, expr) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error("timeout"));
    }, 15000);
    ws.onopen = () => {
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true } }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      resolve(msg.result?.result?.value);
    };
    ws.onerror = (e) => {
      clearTimeout(timer);
      reject(new Error("ws error"));
    };
  });
}

const page = await getTarget();
const text = await evalIn(page.webSocketDebuggerUrl, "document.body.innerText");
console.log("=== ТЕКСТ ОКНА ===");
console.log(text);
const ports = await evalIn(page.webSocketDebuggerUrl, "document.getElementById('ports').textContent");
const status = await evalIn(page.webSocketDebuggerUrl, "document.getElementById('status').textContent");
console.log("\n=== ПРОВЕРКА ===");
console.log("status: " + status);
console.log("ports:  " + ports);
console.log(status === "готов" && /114\d\d/.test(ports) ? "UI В ПОРЯДКЕ" : "UI НЕ ОБНОВИЛСЯ");
