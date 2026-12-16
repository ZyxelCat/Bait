// cdp-paste.mjs — проверка вставки из буфера обмена в окне Байта
// запуск: node tools\cdp-paste.mjs 9223
// Перед запуском положи текст в буфер: Set-Clipboard "проверка вставки"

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

function send(method, params) {
  return new Promise((r) => {
    const id = ++seq;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const evaluate = (expression) =>
  send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }).then(
    (r) => r?.result?.value ?? r?.exceptionDetails?.text ?? r,
  );

// 1. меню по правой кнопке в поле ввода
const menuState = await evaluate(`(async () => {
  const inp = document.getElementById("input");
  inp.value = "";
  inp.focus();
  inp.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 300, clientY: 500 }));
  const vis = (id) => {
    const el = document.getElementById(id);
    return el ? (el.style.display === "none" ? "hidden" : "shown") : "нет элемента";
  };
  const state = {
    cut: vis("ctxCut"),
    copy: vis("ctxCopySel"),
    paste: vis("ctxPaste"),
    selectAll: vis("ctxSelectAll"),
    copyAll: vis("ctxCopyAll"),
  };
  document.getElementById("ctxPaste").click();
  await new Promise((r) => setTimeout(r, 600));
  state.afterPaste = inp.value;
  inp.value = "";
  return state;
})()`);
console.log("меню:", JSON.stringify(menuState, null, 1));

// 2. Ctrl+V
await evaluate(`(() => { const i = document.getElementById("input"); i.value = ""; i.focus(); return 1; })()`);
await send("Input.dispatchKeyEvent", {
  type: "keyDown",
  modifiers: 2,
  key: "v",
  code: "KeyV",
  windowsVirtualKeyCode: 86,
  nativeVirtualKeyCode: 86,
});
await send("Input.dispatchKeyEvent", {
  type: "keyUp",
  modifiers: 2,
  key: "v",
  code: "KeyV",
  windowsVirtualKeyCode: 86,
  nativeVirtualKeyCode: 86,
});
await new Promise((r) => setTimeout(r, 700));
const ctrlV = await evaluate(`document.getElementById("input").value`);
console.log("Ctrl+V:", JSON.stringify(ctrlV));

ws.close();
