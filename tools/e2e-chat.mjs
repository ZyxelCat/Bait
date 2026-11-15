// e2e-chat.mjs — проверка окна: пишем в поле, жмём «Отправить», ждём ответ
const PORT = 9223;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /index\.html/.test(t.url));
if (!page) throw new Error("окно не найдено");

let ws;
let seq = 0;
const pending = new Map();

function connect() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onopen = () => resolve();
    ws.onerror = reject;
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m.result);
        pending.delete(m.id);
      }
    };
  });
}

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

await connect();

const ready = await ev("document.getElementById('state').textContent");
console.log("состояние: " + ready);

async function ask(text) {
  await ev(`(() => {
    const i = document.getElementById('input');
    i.value = ${JSON.stringify(text)};
    i.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('send').click();
    return true;
  })()`);
  const t0 = Date.now();
  let last = "";
  let stable = 0;
  while (Date.now() - t0 < 180000) {
    await sleep(700);
    const busy = await ev("document.getElementById('send').disabled");
    const textNow = await ev("[...document.querySelectorAll('.msg.bot')].map(e=>e.textContent).join('\\n---\\n')");
    if (textNow !== last) {
      last = textNow;
      stable = 0;
    } else {
      stable++;
    }
    if (!busy && stable >= 2) break;
  }
  return { text: last, ms: Date.now() - t0 };
}

for (const q of ["Привет! Ты кто?", "Который час?"]) {
  console.log("\n=== " + q);
  const r = await ask(q);
  console.log(r.text.slice(0, 400));
  console.log(`(${r.ms} мс)`);
  const tools = await ev("[...document.querySelectorAll('.tool')].map(e=>e.textContent.slice(0,80)).join(' | ')");
  if (tools) console.log("инструменты: " + tools);
}

// кнопка "Новый чат"
await ev("document.getElementById('newChat').click()");
await sleep(800);
const afterNew = await ev("document.querySelectorAll('.msg').length");
console.log("\nпосле «Новый чат» сообщений: " + afterNew + " (должно быть 0)");

// выход
await ev("document.getElementById('quit').click()");
console.log("нажал Выход");
ws.close();
