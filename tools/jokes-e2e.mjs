// jokes-e2e.mjs — проверка анекдотов и меню «Копировать» в живом окне Байта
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

function cmd(method, params) {
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function ev(expr, awaitPromise = false) {
  const r = await cmd("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise });
  return r?.result?.value ?? r?.exceptionDetails?.text;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1) ждём «готов»
let state = "";
for (let i = 0; i < 240; i++) {
  state = await ev("document.getElementById('state').textContent");
  if (state === "готов") break;
  await sleep(1000);
}
console.log("состояние: " + state);

async function ask(text) {
  const before = await ev("document.querySelectorAll('.msg.bot').length");
  await ev(`(() => {
    const i = document.getElementById('input');
    i.value = ${JSON.stringify(text)};
    i.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('send').click();
    return true;
  })()`);
  const t0 = Date.now();
  let textNow = "";
  let stable = 0;
  while (Date.now() - t0 < 120000) {
    await sleep(500);
    const busy = await ev("document.getElementById('send').disabled");
    textNow = await ev(`(() => { const a = document.querySelectorAll('.msg.bot'); return a.length > ${before} ? a[a.length-1].textContent : ""; })()`);
    if (textNow) {
      stable = busy ? 0 : stable + 1;
      if (!busy && stable >= 3) break;
    }
  }
  return { text: textNow, ms: Date.now() - t0 };
}

const answers = [];
for (const q of ["расскажи анекдот", "расскажи анекдот", "расскажи анекдот про Штирлица", "три анекдота"]) {
  const r = await ask(q);
  answers.push(r.text);
  console.log("\n=== " + q + "  (" + r.ms + " мс)");
  console.log(r.text.replace(/\n/g, " / ").slice(0, 300));
}

// 2) проверки качества
const bad = answers.filter((t) => /хотите, чтобы|помочь с чем|чем-то ещё|создал ещё/i.test(t));
console.log("\nхвостов «хотите, чтобы я…»: " + bad.length);
const uniq = new Set(answers.map((t) => t.replace(/\s+/g, " ").trim()));
console.log("разных ответов из 4: " + uniq.size);
const empties = answers.filter((t) => !t.trim()).length;
console.log("пустых ответов: " + empties);

// 3) меню «Копировать» по правой кнопке
const menu = await ev(`(() => {
  const bots = document.querySelectorAll('.msg.bot');
  const el = bots[bots.length - 1];
  if (!el) return { err: 'нет сообщения' };
  const p = el.querySelector('p') || el;
  const range = document.createRange();
  range.selectNodeContents(p);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const r = p.getBoundingClientRect();
  p.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5 }));
  const m = document.getElementById('ctxmenu');
  const btn = document.getElementById('ctxCopySel');
  const shown = getComputedStyle(m).display;
  const label = btn.textContent;
  const selLen = String(sel.toString()).length;
  btn.click();
  return { shown, label, selLen, toast: document.getElementById('toast').textContent };
})()`);
console.log("\nменю по правой кнопке: " + JSON.stringify(menu));
await sleep(400);
const toast = await ev("document.getElementById('toast').className + '|' + document.getElementById('toast').textContent");
console.log("подсказка: " + toast);

ws.close();
