const dot = document.getElementById("dot");
const stateEl = document.getElementById("state");
const chatEl = document.getElementById("chat");
const hintEl = document.getElementById("hint");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("send");
const stopBtn = document.getElementById("stop");
const progressEl = document.getElementById("progress");
const pbar = document.getElementById("pbar");
const pmsg = document.getElementById("pmsg");
const pspeed = document.getElementById("pspeed");

let busy = false;
let engineReady = false;
let botEl = null;
let hasMessages = false;

// ---------- статус ----------
function setState(s) {
  const ready = s.step === "ready";
  const downloading = s.step === "download";
  dot.className = "dot " + (ready ? "ok" : s.step === "error" ? "bad" : "");
  stateEl.textContent = ready ? "готов" : s.step === "error" ? s.text : s.text || "…";

  progressEl.className = downloading ? "on" : "";
  if (downloading) {
    const pct = Math.max(0, Math.min(100, Number(s.pct) || 0));
    pbar.style.width = pct + "%";
    pmsg.textContent = s.gotText ? `модель: ${s.gotText}` : "скачиваю модель";
    const speed = Number(s.mbps) || 0;
    pspeed.textContent = speed > 0 ? `${pct.toFixed(0)}% · ${speed.toFixed(1)} МБ/с` : `${pct.toFixed(0)}%`;
  }

  if (ready) inputEl.focus();
  engineReady = ready;
  sendBtn.title = ready ? "" : "движок ещё запускается";
  updateButtons();
}

// ---------- сообщения ----------
function dropHint() {
  if (hasMessages) return;
  hasMessages = true;
  if (hintEl && hintEl.parentNode) hintEl.remove();
}

function addMsg(role, text) {
  dropHint();
  const el = document.createElement("div");
  el.className = "msg " + role;
  el.textContent = text;
  chatEl.appendChild(el);
  chatEl.scrollTop = chatEl.scrollHeight;
  return el;
}

function addTool(name, args) {
  dropHint();
  const el = document.createElement("div");
  el.className = "tool";
  const b = document.createElement("b");
  b.textContent = name;
  el.appendChild(b);
  const res = document.createElement("span");
  res.className = "res";
  res.textContent = " — вызываю…";
  el.appendChild(res);
  chatEl.appendChild(el);
  chatEl.scrollTop = chatEl.scrollHeight;
  return res;
}

function setLastToolResult(text) {
  const tools = chatEl.querySelectorAll(".tool .res");
  if (!tools.length) return;
  const last = tools[tools.length - 1];
  last.textContent = " — " + String(text).replace(/\s+/g, " ").slice(0, 160);
}

function updateButtons() {
  sendBtn.disabled = busy || !engineReady;
  stopBtn.style.display = busy ? "inline-block" : "none";
  sendBtn.style.display = busy ? "none" : "inline-block";
}

function send() {
  const text = inputEl.value.trim();
  if (!text || busy) return;
  inputEl.value = "";
  inputEl.style.height = "auto";
  window.bait.chat(text);
}

// ---------- события чата ----------
window.bait.onChat((ev) => {
  if (ev.type === "busy") {
    busy = !!ev.value;
    updateButtons();
    return;
  }
  if (ev.type === "user") {
    addMsg("user", ev.text);
    return;
  }
  if (ev.type === "delta") {
    if (!botEl) {
      botEl = addMsg("bot", "");
      botEl.classList.add("empty");
    }
    botEl.textContent += ev.text;
    botEl.classList.remove("empty");
    chatEl.scrollTop = chatEl.scrollHeight;
    return;
  }
  if (ev.type === "tool_start") {
    addTool(ev.name, ev.args);
    return;
  }
  if (ev.type === "tool_result") {
    setLastToolResult(ev.result);
    return;
  }
  if (ev.type === "error") {
    const el = addMsg("bot", "Ошибка: " + ev.text);
    el.classList.add("err");
    botEl = null;
    return;
  }
  if (ev.type === "done") {
    botEl = null;
    return;
  }
});

window.bait.onState(setState);
window.bait.getState().then(setState);

// ---------- ввод ----------
sendBtn.onclick = send;
stopBtn.onclick = () => window.bait.stop();
inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});
inputEl.addEventListener("input", () => {
  inputEl.style.height = "auto";
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + "px";
});

document.getElementById("newChat").onclick = async () => {
  if (busy) window.bait.stop();
  await window.bait.newChat();
  chatEl.innerHTML = "";
  hasMessages = false;
  botEl = null;
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Новый чат. Спроси что-нибудь.";
  chatEl.appendChild(hint);
  inputEl.focus();
};
document.getElementById("openLog").onclick = () => window.bait.openLog();
document.getElementById("quit").onclick = () => window.bait.quit();
document.getElementById("mic").onclick = () => {
  addMsg("bot", "Голосовой ввод подключу на следующем шаге (А3.1): нужен Vosk и кнопка-микрофон.");
};
