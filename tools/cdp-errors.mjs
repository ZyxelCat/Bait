// ловит ошибки загрузки страницы: console + exceptions + CSP
const PORT = Number(process.argv[2] || 9223);
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
if (!page) throw new Error("окно не найдено");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
const done = new Promise((resolve) => {
  ws.onopen = () => {
    send("Runtime.enable");
    send("Log.enable");
    send("Page.enable");
    setTimeout(() => send("Page.reload", { ignoreCache: true }), 300);
    setTimeout(resolve, 7000);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      console.log("EXC: " + (d.exception && d.exception.description || d.text));
    }
    if (m.method === "Log.entryAdded") {
      const en = m.params.entry;
      console.log("LOG[" + en.level + "]: " + en.text + (en.url ? " " + en.url : ""));
    }
    if (m.method === "Runtime.consoleAPICalled") {
      console.log("CONSOLE: " + m.params.args.map((a) => a.value ?? a.description).join(" "));
    }
  };
});
await done;
ws.close();
