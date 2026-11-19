const dot = document.getElementById("dot");
const stateEl = document.getElementById("state");
const chatEl = document.getElementById("chat");
const hintEl = document.getElementById("hint");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("send");
const stopBtn = document.getElementById("stop");
const progressEl = document.getElementById("progress");
const micBtn = document.getElementById("mic");
const pbar = document.getElementById("pbar");
const pmsg = document.getElementById("pmsg");
const pspeed = document.getElementById("pspeed");
const extraEl = document.getElementById("extra");
const xtext = document.getElementById("xtext");
const xbar = document.getElementById("xbar");

let busy = false;
let engineReady = false;
let micBusy = false;
let botEl = null;
let botRaw = "";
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
    const what = s.what || "модель";
    pmsg.textContent = s.gotText ? `${what}: ${s.gotText}` : "скачиваю " + what;
    const speed = Number(s.mbps) || 0;
    pspeed.textContent = speed > 0 ? `${pct.toFixed(0)}% · ${speed.toFixed(1)} МБ/с` : `${pct.toFixed(0)}%`;
  }

  // фоновая докачка голоса и офиса: чат уже работает
  if (s.extra && s.extra.title !== undefined) {
    extraEl.className = "on";
    const pct = Math.max(0, Math.min(100, Number(s.extra.pct) || 0));
    const sp = Number(s.extra.speed) || 0;
    const line = s.extra.text || `докачиваю ${s.extra.title} ${pct.toFixed(0)}%`;
    xtext.textContent = line + (sp > 0 ? ` · ${sp.toFixed(1)} МБ/с` : "");
    xbar.style.width = pct + "%";
  } else {
    extraEl.className = "";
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
  if (role === "bot") el.innerHTML = mdRender(text);
  else el.textContent = text;
  chatEl.appendChild(el);
  chatEl.scrollTop = chatEl.scrollHeight;
  return el;
}

// ---------- markdown без библиотек (CSP запрещает внешние скрипты) ----------
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const HL_RE =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)|(\/\/[^\n]*|#[^\n]*)|(\b\d+(?:\.\d+)?\b)|(\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|class|new|await|async|import|from|export|default|try|catch|finally|throw|def|elif|lambda|pass|raise|with|as|print|True|False|None|true|false|null|undefined|void|and|or|not|in|is|public|private|static|struct|int|str|float|bool)\b)/g;

function hlCode(src) {
  return esc(src).replace(HL_RE, (m, str, com, num, kw) => {
    if (str) return '<span class="s">' + str + "</span>";
    if (com) return '<span class="c">' + com + "</span>";
    if (num) return '<span class="n">' + num + "</span>";
    return '<span class="k">' + kw + "</span>";
  });
}

function inlineMd(s) {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  t = t.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<i>$2</i>");
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="#" data-href="$2">$1</a>');
  return t;
}

function splitRow(line) {
  let s = String(line).trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function isTableSep(line) {
  const s = String(line).trim();
  return s.includes("|") && /^[\s|:\-]+$/.test(s) && /-{3,}/.test(s);
}

function mdRender(src) {
  const lines = String(src == null ? "" : src).replace(/\r\n/g, "\n").split("\n");
  let html = "";
  let list = "";
  let para = [];
  let code = null;

  const closeList = () => {
    if (list) {
      html += "</" + list + ">";
      list = "";
    }
  };
  const flushPara = () => {
    if (!para.length) return;
    html += "<p>" + para.map(inlineMd).join("<br>") + "</p>";
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (code) {
      if (/^\s*```/.test(line)) {
        const body = code.lines.join("\n");
        html +=
          '<pre class="code">' +
          (code.lang ? '<span class="lang">' + esc(code.lang) + "</span>" : "") +
          "<code>" + hlCode(body) + "</code></pre>";
        code = null;
      } else {
        code.lines.push(line);
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushPara();
      closeList();
      code = { lang: line.replace(/^\s*```/, "").trim(), lines: [] };
      continue;
    }
    if (!line.trim()) {
      flushPara();
      closeList();
      continue;
    }
    let m;
    if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) {
      flushPara();
      closeList();
      const lvl = Math.min(m[1].length + 2, 5);
      html += "<h" + lvl + ">" + inlineMd(m[2]) + "</h" + lvl + ">";
      continue;
    }
    // таблица: строка с | и следующая строка-разделитель |---|
    if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flushPara();
      closeList();
      const head = splitRow(line);
      let j = i + 2;
      const rows = [];
      while (j < lines.length && lines[j].includes("|") && lines[j].trim()) {
        rows.push(splitRow(lines[j]));
        j++;
      }
      html += "<table><thead><tr>" + head.map((c) => "<th>" + inlineMd(c) + "</th>").join("") + "</tr></thead><tbody>";
      for (const r of rows) {
        html += "<tr>" + r.map((c) => "<td>" + inlineMd(c) + "</td>").join("") + "</tr>";
      }
      html += "</tbody></table>";
      i = j - 1;
      continue;
    }
    if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) {
      flushPara();
      if (list !== "ul") {
        closeList();
        html += "<ul>";
        list = "ul";
      }
      html += "<li>" + inlineMd(m[1]) + "</li>";
      continue;
    }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      flushPara();
      if (list !== "ol") {
        closeList();
        html += "<ol>";
        list = "ol";
      }
      html += "<li>" + inlineMd(m[1]) + "</li>";
      continue;
    }
    if (list) closeList();
    para.push(line.trim());
  }
  if (code) html += '<pre class="code"><code>' + hlCode(code.lines.join("\n")) + "</code></pre>";
  closeList();
  flushPara();
  return html;
}

// чистый текст для озвучки: без разметки и блоков кода
function plainForSpeech(text) {
  return String(text == null ? "" : text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_#>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function addMsgActions(el, text) {
  const raw = String(text == null ? "" : text);
  const said = plainForSpeech(raw);
  if (!said && !raw.trim()) return;
  const box = document.createElement("div");
  box.className = "actions";
  if (said) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = "прослушать этот ответ";
    b.textContent = "▶ прослушать";
    b.onclick = () => window.bait.voiceSpeak(said);
    box.appendChild(b);
  }
  const c = document.createElement("button");
  c.type = "button";
  c.title = "скопировать ответ";
  c.textContent = "копировать";
  c.onclick = async () => {
    await window.bait.clipboardWrite(raw.replace(/\s+$/, ""));
    const old = c.textContent;
    c.textContent = "скопировано";
    c.classList.add("done");
    setTimeout(() => {
      c.textContent = old;
      c.classList.remove("done");
    }, 1500);
  };
  box.appendChild(c);
  el.appendChild(box);
}

// оставлено для старых мест вызова
function addSpeakBtn(el, text) {
  addMsgActions(el, text);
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
  micBtn.disabled = !engineReady;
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
      botRaw = "";
    }
    botRaw += ev.text;
    botEl.innerHTML = mdRender(botRaw);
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
    botRaw = "";
    return;
  }
  if (ev.type === "done") {
    if (botEl && botRaw.trim()) {
      botEl.innerHTML = mdRender(botRaw);
      addSpeakBtn(botEl, botRaw);
    }
    botEl = null;
    botRaw = "";
    return;
  }
  if (ev.type === "voice") {
    if (ev.kind === "listening") stateEl.textContent = "слушаю…";
    else if (ev.kind === "done") stateEl.textContent = "готов";
    else if (ev.kind === "error" && ev.text && ev.text !== "ничего не расслышал") stateEl.textContent = ev.text;
    return;
  }
  if (ev.type === "speak_start") {
    stateEl.dataset.base = stateEl.textContent;
    stateEl.textContent = "говорю…";
    return;
  }
  if (ev.type === "speak_end") {
    if (stateEl.dataset.base) stateEl.textContent = stateEl.dataset.base;
    return;
  }
});

// ссылки в ответах — в обычный браузер
chatEl.addEventListener("click", (e) => {
  const a = e.target && e.target.closest ? e.target.closest("a[data-href]") : null;
  if (!a) return;
  e.preventDefault();
  window.bait.openUrl(a.dataset.href);
});

window.bait.onState(setState);
window.bait.getState().then(setState);

// ---------- ввод ----------
sendBtn.onclick = send;
stopBtn.onclick = () => {
  window.bait.stop();
  window.bait.voiceStop();
  if (micBusy) window.bait.voiceCancel();
};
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

// горячие клавиши окна
document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "m") {
    e.preventDefault();
    document.getElementById("mic").click();
  } else if (k === "l") {
    e.preventDefault();
    inputEl.focus();
  } else if (k === "h") {
    e.preventDefault();
    document.getElementById("histBtn").click();
  }
});

document.getElementById("newChat").onclick = async () => {
  if (busy) window.bait.stop();
  await window.bait.newChat();
  chatEl.innerHTML = "";
  hasMessages = false;
  botEl = null;
  botRaw = "";
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Новый чат. Спроси что-нибудь.";
  chatEl.appendChild(hint);
  inputEl.focus();
};

// ---------- история бесед ----------
const histPanel = document.getElementById("histPanel");
const histList = document.getElementById("histList");
const histSearch = document.getElementById("histSearch");

function whenText(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return time;
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }) + " " + time;
}

function clearChatForHistory() {
  chatEl.querySelectorAll(".msg").forEach((n) => n.remove());
  const h = chatEl.querySelector(".hint");
  if (h) h.remove();
  hasMessages = false;
  botEl = null;
  botRaw = "";
}

function renderHistory(messages) {
  clearChatForHistory();
  if (!messages || !messages.length) {
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = "Эта беседа пуста.";
    chatEl.appendChild(hint);
    return;
  }
  for (const m of messages) {
    const el = addMsg(m.role, m.text);
    if (m.role === "bot") addSpeakBtn(el, m.text);
  }
  chatEl.scrollTop = chatEl.scrollHeight;
}

async function openHist() {
  const q = (histSearch.value || "").trim();
  voicePanel.classList.remove("on");
  const list = q ? await window.bait.sessionsSearch(q) : await window.bait.sessionsList();
  const cur = await window.bait.sessionsCurrent();
  histList.innerHTML = "";
  if (!list || !list.length) {
    const e = document.createElement("div");
    e.className = "empty";
    e.textContent = q ? "Ничего не нашлось." : "Пока нет сохранённых бесед.";
    histList.appendChild(e);
  }
  for (const s of list || []) {
    const item = document.createElement("div");
    item.className = "item" + (s.id === cur.id ? " cur" : "");
    item.dataset.id = s.id;
    const main = document.createElement("div");
    main.className = "main";
    const ttl = document.createElement("span");
    ttl.className = "ttl";
    ttl.textContent = s.title || "беседа";
    main.appendChild(ttl);
    if (s.snippet) {
      const sn = document.createElement("span");
      sn.className = "snip";
      sn.textContent = s.snippet;
      main.appendChild(sn);
    }
    const when = document.createElement("span");
    when.className = "when";
    when.textContent = whenText(s.updated);
    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "×";
    del.title = "удалить беседу";
    del.onclick = async (e) => {
      e.stopPropagation();
      const r = await window.bait.sessionDelete(s.id);
      if (s.id === cur.id) {
        clearChatForHistory();
        botEl = null;
        botRaw = "";
      }
      openHist();
      if (r && r.list === undefined) return;
    };
    item.onclick = async () => {
      const r = await window.bait.sessionOpen(s.id);
      if (!r || !r.ok) return;
      renderHistory(r.messages);
      histPanel.classList.remove("on");
      inputEl.focus();
    };
    item.appendChild(main);
    item.appendChild(when);
    item.appendChild(del);
    histList.appendChild(item);
  }
  histPanel.classList.add("on");
}

let histTimer = null;
histSearch.addEventListener("input", () => {
  clearTimeout(histTimer);
  histTimer = setTimeout(() => openHist(), 180);
});

document.getElementById("histExport").onclick = async () => {
  const btn = document.getElementById("histExport");
  const r = await window.bait.sessionExport("");
  if (r && r.ok) {
    btn.textContent = "сохранено";
    btn.title = r.path;
    setTimeout(() => (btn.textContent = "Экспорт"), 1800);
  } else if (r && r.error) {
    btn.textContent = "ошибка";
    btn.title = r.error;
    setTimeout(() => (btn.textContent = "Экспорт"), 1800);
  }
};

document.getElementById("histBtn").onclick = () => {
  if (histPanel.classList.contains("on")) histPanel.classList.remove("on");
  else openHist();
};
document.getElementById("histClose").onclick = () => histPanel.classList.remove("on");

// при старте показываем последнюю беседу
window.bait.sessionsCurrent().then((r) => {
  if (r && r.messages && r.messages.length) renderHistory(r.messages);
});
document.getElementById("openLogBtn").onclick = () => window.bait.openLog();
document.getElementById("quit").onclick = () => window.bait.quit();
document.getElementById("mic").onclick = async () => {
  if (micBusy) {
    await window.bait.voiceCancel();
    return;
  }
  if (busy) {
    addMsg("bot", "Подожди, я ещё отвечаю — потом нажми «Голос».");
    return;
  }
  micBusy = true;
  micBtn.classList.add("rec");
  micBtn.textContent = "Слушаю…";
  try {
    const r = await window.bait.voiceListen();
    if (r && r.text) {
      inputEl.value = r.text;
      send();
    } else if (r && r.error && r.error !== "не расслышал") {
      addMsg("bot", "Голос: " + r.error);
    }
  } finally {
    micBusy = false;
    micBtn.classList.remove("rec");
    micBtn.textContent = "Голос";
    if (engineReady) stateEl.textContent = "готов";
  }
};

// ---------- цветовая гамма окна ----------
const THEMES = [
  ["night", "01 · ночная синяя"],
  ["graphite", "02 · графит"],
  ["black", "03 · чёрная (OLED)"],
  ["forest", "04 · тёмно-зелёная"],
  ["violet", "05 · тёмно-фиолетовая"],
  ["coffee", "06 · кофейная"],
  ["light", "07 · светлая"],
  ["cream", "08 · светлая тёплая"],
  ["sky", "09 · светлая голубая"],
  ["contrast", "10 · высокий контраст"],
];

const themeSel = document.getElementById("themeSel");
let themeId = "night";

function applyTheme(id) {
  themeId = THEMES.some(([t]) => t === id) ? id : "night";
  document.body.dataset.theme = themeId;
  if (themeSel) themeSel.value = themeId;
}

themeSel.innerHTML = "";
for (const [id, title] of THEMES) {
  const o = document.createElement("option");
  o.value = id;
  o.textContent = title;
  themeSel.appendChild(o);
}
themeSel.onchange = async () => {
  applyTheme(themeSel.value);
  await window.bait.settingsSet({ theme: themeId });
};
window.bait.settingsGet().then((s) => applyTheme((s && s.theme) || "night"));

// ---------- выбор голоса и скорости ----------
const voicePanel = document.getElementById("voicePanel");
const voiceCfgBtn = document.getElementById("voiceCfg");
const voiceSel = document.getElementById("voiceSel");
const rateRange = document.getElementById("rateRange");
const rateVal = document.getElementById("rateVal");
const rateRow = document.getElementById("rateRow");
const voiceNote = document.getElementById("voiceNote");
let voicesLoaded = false;

function syncVoiceNote() {
  const isSilero = String(voiceSel.value || "").startsWith("silero:");
  rateRange.disabled = isSilero;
  rateRow.classList.toggle("dim", isSilero);
  voiceNote.textContent = isSilero
    ? "Нейроголос говорит в своём темпе — ползунок скорости к нему не применяется."
    : "Так Байт читает ответы вслух.";
}

async function openVoicePanel() {
  const s = await window.bait.settingsGet();
  if (!voicesLoaded) {
    voiceSel.innerHTML = "";
    const list = await window.bait.voicesList();
    if (!list || !list.length) {
      const o = document.createElement("option");
      o.textContent = "системные голоса не найдены";
      o.value = "";
      voiceSel.appendChild(o);
      voiceSel.disabled = true;
    } else {
      for (const item of list) {
        const value = typeof item === "string" ? item : item.value;
        const title = typeof item === "string" ? item : item.title || item.value;
        const o = document.createElement("option");
        o.value = value;
        o.textContent = title;
        voiceSel.appendChild(o);
      }
    }
    voicesLoaded = true;
  }
  if (s && s.voiceName) voiceSel.value = s.voiceName;
  if (!voiceSel.value && voiceSel.options.length) voiceSel.selectedIndex = 0;
  const rate = Number(s && s.voiceRate) || 0;
  rateRange.value = String(rate);
  rateVal.textContent = String(rate);
  syncVoiceNote();
  feedInput.value = (s && s.updateFeed) || "";
  histPanel.classList.remove("on");
  voicePanel.classList.add("on");
  if (feedInput.value.trim()) {
    updateNote.textContent = "проверяю…";
    paintUpdate(await window.bait.updateCheck());
  }
}

voiceCfgBtn.onclick = () => {
  if (voicePanel.classList.contains("on")) voicePanel.classList.remove("on");
  else openVoicePanel();
};

voiceSel.onchange = async () => {
  syncVoiceNote();
  await window.bait.settingsSet({ voiceName: voiceSel.value });
};

rateRange.oninput = () => {
  rateVal.textContent = rateRange.value;
};

rateRange.onchange = async () => {
  rateVal.textContent = rateRange.value;
  await window.bait.settingsSet({ voiceRate: Number(rateRange.value) });
};

document.getElementById("voiceTest").onclick = () => {
  window.bait.voiceSpeak("Так я буду читать ответы. Проверка голоса и скорости.");
};

document.getElementById("voiceClose").onclick = () => voicePanel.classList.remove("on");

// ---------- размер текста ----------
const fontVal = document.getElementById("fontVal");
let fontSize = 14;

function applyFont(size, save) {
  fontSize = Math.max(11, Math.min(22, Math.round(size)));
  document.body.style.fontSize = fontSize + "px";
  fontVal.textContent = String(fontSize);
  if (save) window.bait.settingsSet({ fontSize });
}

document.getElementById("fontMinus").onclick = () => applyFont(fontSize - 1, true);
document.getElementById("fontPlus").onclick = () => applyFont(fontSize + 1, true);
document.getElementById("fontReset").onclick = () => applyFont(14, true);
window.bait.settingsGet().then((s) => {
  applyFont(Number(s && s.fontSize) || 14, false);
});

// клик мимо панели её закрывает
document.addEventListener("mousedown", (e) => {
  if (!voicePanel.classList.contains("on")) return;
  if (voicePanel.contains(e.target) || voiceCfgBtn.contains(e.target)) return;
  voicePanel.classList.remove("on");
});

// ---------- озвучка ----------
const ttsBtn = document.getElementById("tts");
let voiceOn = false;

function paintTts() {
  ttsBtn.classList.toggle("on", voiceOn);
  ttsBtn.title = voiceOn ? "озвучка включена — нажми, чтобы выключить" : "читать ответы вслух";
}

window.bait.settingsGet().then((s) => {
  voiceOn = !!(s && s.voiceOn);
  paintTts();
});

ttsBtn.onclick = async () => {
  voiceOn = !voiceOn;
  paintTts();
  const s = await window.bait.settingsSet({ voiceOn });
  voiceOn = !!s.voiceOn;
  paintTts();
  if (!voiceOn) window.bait.voiceStop();
};

// ---------- обновления ----------
const appVerEl = document.getElementById("appVer");
const feedInput = document.getElementById("feedInput");
const updateNote = document.getElementById("updateNote");
const updateCheckBtn = document.getElementById("updateCheck");
const updateDlBtn = document.getElementById("updateDownload");
let updateUrl = "";

window.bait.updateVersion().then((v) => {
  appVerEl.textContent = v || "—";
});

function paintUpdate(r) {
  updateNote.className = "note";
  updateUrl = "";
  updateDlBtn.style.display = "none";
  if (!r) return;
  if (r.error) {
    updateNote.textContent = "не удалось проверить: " + r.error;
    return;
  }
  if (r.reason) {
    updateNote.textContent = r.reason;
    return;
  }
  if (r.available && r.url) {
    updateNote.className = "note ok";
    updateNote.textContent =
      "есть версия " + r.latest + " (сейчас " + r.current + ")" + (r.notes ? " — " + r.notes : "");
    updateUrl = r.url;
    updateDlBtn.style.display = "inline-block";
  } else if (r.available) {
    updateNote.className = "note warn";
    updateNote.textContent = "есть версия " + r.latest + ", но в источнике нет поля url";
  } else {
    updateNote.textContent = "у тебя последняя версия (" + r.current + ")";
  }
}

updateCheckBtn.onclick = async () => {
  const feed = feedInput.value.trim();
  await window.bait.settingsSet({ updateFeed: feed });
  updateNote.className = "note";
  updateNote.textContent = "проверяю…";
  paintUpdate(await window.bait.updateCheck());
};

updateDlBtn.onclick = () => {
  if (updateUrl) window.bait.updateOpen(updateUrl);
};

