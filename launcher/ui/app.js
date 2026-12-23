const dot = document.getElementById("dot");
const stateEl = document.getElementById("state");
const chatEl = document.getElementById("chat");
const hintEl = document.getElementById("hint");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("send");
const stopBtn = document.getElementById("stop");
const progressEl = document.getElementById("progress");
const micBtn = document.getElementById("mic");
const attachBtn = document.getElementById("attach");
const attachBar = document.getElementById("attachBar");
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
let botFile = null;
let hasMessages = false;
let lastSentText = ""; // чтобы вернуть текст в поле, если движок ещё не готов
let attachFiles = []; // прикреплённые файлы: [{path, name, size, kind}]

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
  if (role === "bot") {
    const sp = weatherSplit(text);
    el.innerHTML = (sp.data ? buildWeatherCardHtml(sp.data) + "\n" : "") + mdRender(fixNewsMarkdown(sp.text));
  } else el.textContent = text;
  chatEl.appendChild(el);
  chatEl.scrollTop = chatEl.scrollHeight;
  return el;
}

// ---------- markdown без библиотек (CSP запрещает внешние скрипты) ----------
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ---------- погода: вырезаем @@WEATHER@@<JSON>@@ из текста (DOM и озвучка) ----------
function weatherSplit(raw) {
  const text = String(raw == null ? "" : raw);
  const m = text.match(/@@WEATHER@@([\s\S]*?)@@/);
  let data = null;
  if (m) {
    try { data = JSON.parse(m[1]); } catch (e) { data = null; }
  }
  const clean = text
    .replace(/@@WEATHER@@[\s\S]*?@@/g, " ")
    .replace(/@@WEATHER@@[\s\S]*$/, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "").replace(/\n+$/, "").replace(/\s+$/, "");
  return { text: clean, data };
}

// ---------- инлайн-SVG карточки (без внешних файлов, CSP) ----------
const wSvgSize = "0 0 44 44";
function wSvg(inner, big) {
  const s = big ? 'width="46" height="46" viewBox="' + wSvgSize + '"' : 'width="20" height="20" viewBox="' + wSvgSize + '"';
  return '<svg ' + s + ' aria-hidden="true">' + inner + "</svg>";
}
const WSVG = {
  sun: '<circle cx="22" cy="22" r="11" fill="#f7c948" stroke="#e8a81a" stroke-width="1.5"/><g stroke="#f4d47a" stroke-width="1.7" stroke-linecap="round"><line x1="22" y1="2" x2="22" y2="10"/><line x1="22" y1="34" x2="22" y2="42"/><line x1="2" y1="22" x2="10" y2="22"/><line x1="34" y1="22" x2="42" y2="22"/><line x1="9" y1="9" x2="14.6" y2="14.6"/><line x1="29.4" y1="9" x2="35.4" y2="14.6"/><line x1="9" y1="35" x2="14.6" y2="29.4"/><line x1="35.4" y1="35" x2="29.8" y2="29.4"/></g>',
  cloudSun: '<circle cx="30" cy="16" r="8" fill="#f7c948" stroke="#e8a81a" stroke-width="1.3"/><g stroke="#f4d47a" stroke-width="1.4" stroke-linecap="round"><line x1="30" y1="10" x2="30" y2="14"/><line x1="33" y1="13" x2="35" y2="15"/></g><rect x="6" y="18" rx="5" width="30" height="18" fill="#d8e2ee" stroke="#9aa7b8" stroke-width="1.4"/><circle cx="16" cy="26" r="8" fill="#e4edf4"/>',
  cloud: '<rect x="7" y="16" rx="5" width="30" height="19" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="16" cy="25" r="9" fill="#dbe6f1"/><circle cx="30" cy="22" r="8" fill="#dbe6f1"/>',
  fog: '<rect x="5" y="14" rx="5" width="34" height="20" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="14" cy="25" r="7" fill="#dbe6f1"/><circle cx="30" cy="24" r="7" fill="#dbe6f1"/><line x1="6" y1="34" x2="38" y2="34" stroke="#8ea9bd" stroke-width="2" stroke-linecap="round"/>',
  drizzle: '<rect x="7" y="15" rx="5" width="30" height="18" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="17" cy="24" r="8" fill="#dbe6f1"/><circle cx="30" cy="22" r="7" fill="#dbe6f1"/><g stroke="#7fb6e8" stroke-width="1.7" stroke-linecap="round"><line x1="12" y1="36" x2="12" y2="40"/><line x1="19" y1="37" x2="19" y2="40"/><line x1="26" y1="36" x2="26" y2="40"/></g>',
  rain: '<rect x="7" y="14" rx="5" width="30" height="19" fill="#bfd2e4" stroke="#8fa5ba" stroke-width="1.4"/><circle cx="18" cy="22" r="9" fill="#cfe0ee"/><g stroke="#7fb6e8" stroke-width="1.9" stroke-linecap="round"><line x1="12" y1="35" x2="12" y2="41"/><line x1="20" y1="36" x2="20" y2="41"/><line x1="28" y1="35" x2="28" y2="41"/></g>',
  snow: '<rect x="7" y="15" rx="5" width="30" height="18" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="18" cy="22" r="8" fill="#dbe6f1"/><g fill="#ffffff" stroke="#b9d2e8" stroke-width="1.2"><circle cx="13" cy="36" r="2.6"/><circle cx="21" cy="38" r="2.6"/><circle cx="29" cy="36" r="2.6"/></g>',
  snowRain: '<rect x="7" y="15" rx="5" width="30" height="18" fill="#bfd2e4" stroke="#8fa5ba" stroke-width="1.4"/><circle cx="18" cy="22" r="8" fill="#cfe0ee"/><g stroke="#7fb6e8" stroke-width="1.8" stroke-linecap="round"><line x1="11" y1="36" x2="11" y2="40"/><line x1="20" y1="36" x2="20" y2="40"/><line x1="29" y1="36" x2="29" y2="40"/></g><circle cx="23" cy="34" r="2.2" fill="#ffffff" stroke="#b9d2e8" stroke-width="1"/>',
  storm: '<path d="M13 34 L19 22 L22 14 L25 22 L31 34" fill="#f7b74b" stroke="#e8941c" stroke-width="1.6"/><g stroke="#f2d98a" stroke-width="1.5" stroke-linecap="round"><line x1="22" y1="9" x2="22" y2="13"/><line x1="13" y1="16" x2="17" y2="19"/><line x1="27" y1="16" x2="31" y2="20"/><line x1="28" y1="26" x2="32" y2="30"/></g>',
  wind: '<path d="M8 14 Q16 6 24 14 Q32 22 38 26" fill="none" stroke="#9bc2d8" stroke-width="2.6" stroke-linecap="round"/><g stroke="#89b3c7" stroke-width="1.7" stroke-linecap="round"><line x1="12" y1="22" x2="20" y2="22"/><line x1="22" y1="26" x2="32" y2="26"/><line x1="8" y1="36" x2="18" y2="36"/></g>',
  drop: '<path d="M22 12 C26 6 35 7 37 16 C39 26 32 36 22 38 C12 36 6 26 9 16 C11 7 20 6 22 12 Z" fill="#7fb6e8" stroke="#5fa6dd" stroke-width="1.4"/>',
  thermo: '<rect x="15" y="12" width="14" height="20" rx="4" fill="#e87a3b" stroke="#c96022" stroke-width="1.4"/><line x1="22" y1="34" x2="22" y2="41" stroke="#c96022" stroke-width="2.4" stroke-linecap="round"/>',
  gauge: '<circle cx="22" cy="22" r="12" fill="none" stroke="#cfd9e6" stroke-width="3"/><path d="M22 10 A12 12 0 0 1 34 20" fill="none" stroke="#8ab6e0" stroke-width="3" stroke-linecap="round"/><circle cx="22" cy="22" r="3" fill="#9aa7b8"/>',
  carIce: '<rect x="9" y="20" width="26" height="12" rx="3" fill="#e96a6a" stroke="#c44950" stroke-width="1.4"/><rect x="13" y="16" width="6" height="6" rx="2" fill="#d9933b"/><rect x="25" y="16" width="6" height="6" rx="2" fill="#d9933b"/><g stroke="#c44950" stroke-width="2" stroke-linecap="round"><line x1="8" y1="32" x2="20" y2="32"/><line x1="24" y1="30" x2="36" y2="32"/></g>',
  bolt: '<polygon points="22 9 26 4 22 16 28 10 26 22 22 14 18 22" fill="#f5cc4c" stroke="#e0a81f" stroke-width="1.4"/>',
  sunrise: '<circle cx="30" cy="18" r="9" fill="#f7c948" stroke="#e8a81a" stroke-width="1.3"/><line x1="8" y1="32" x2="40" y2="32" stroke="#8ea9bd" stroke-width="2"/><g stroke="#f4d47a" stroke-width="1.5" stroke-linecap="round"><line x1="28" y1="23" x2="34" y2="23"/><line x1="26" y1="28" x2="32" y2="28"/></g>',
  sunset: '<circle cx="30" cy="26" r="9" fill="#f2a93b" stroke="#d8841d" stroke-width="1.3"/><line x1="8" y1="16" x2="40" y2="16" stroke="#8ea9bd" stroke-width="2"/><g stroke="#f0d27a" stroke-width="1.5" stroke-linecap="round"><line x1="28" y1="20" x2="34" y2="20"/><line x1="26" y1="24" x2="32" y2="24"/></g>',
  moon: '<circle cx="22" cy="22" r="12" fill="#cfd8e3" stroke="#9aa7b8" stroke-width="1.4"/>',
};

// иконка погоды по WMO-коду: 0-1 солнце, 2 солнце+облако, 3 облачно, 45/48 туман, 51-57 морось,
// 61-67 дождь, 71-77 снег, 80-82 ливень, 85-86 снег с дождём, 95-99 гроза
function wIconByCode(code, big) {
  const c = Number(code);
  if (c >= 95) return wSvg(WSVG.storm, big);
  if (c >= 85) return wSvg(WSVG.snowRain, big);
  if (c >= 80) return wSvg(WSVG.rain, big);
  if (c >= 71) return wSvg(WSVG.snow, big);
  if (c >= 61) return wSvg(WSVG.rain, big);
  if (c >= 51) return wSvg(WSVG.drizzle, big);
  if (c >= 45) return wSvg(WSVG.fog, big);
  if (c === 3) return wSvg(WSVG.cloud, big);
  if (c === 2) return wSvg(WSVG.cloudSun, big);
  return wSvg(WSVG.sun, big);
}

function wMoonIcon(frac, waxing) {
  const lit = Math.min(1, Math.max(0, Number(frac) || 0));
  let inner = WSVG.moon;
  if (lit < 0.25) inner += '<path d="M22 10 A12 12 0 0 1 34 22 L22 22 Z" fill="#f6e29a"/>';
  else if (lit < 0.75) inner += '<path d="M10 22 A12 12 0 0 1 34 22 L34 24 A8 8 0 0 0 10 24 Z" fill="#f6e29a"/>';
  else inner += '<circle cx="22" cy="22" r="10" fill="#f6e29a"/>';
  if (!waxing) return wSvg('<g transform="scale(-1,1) translate(-44,0)">' + inner + "</g>", false);
  return wSvg(inner, false);
}

function wDayLabel(i, wd) { return i === 0 ? "Сегодня" : i === 1 ? "Завтра" : wd || ""; }

function buildWeatherCardHtml(wo) {
  if (!wo || !wo.city) return "";
  const cur = wo.current || {};
  const icon = wIconByCode(cur.code, true);
  const t = cur.temp == null ? "-" : Math.round(Number(cur.temp)) + "\u00b0";
  const lines = [];
  lines.push('<div class="wcard">');
  lines.push('<div class="wtop"><div class="wicon">' + icon + '</div><div class="wtemp">' + esc(String(t)) + '</div><div class="wcity"><div class="wname">' + esc(wo.city) + "</div>" + (cur.desc ? '<div class="wdesc">' + esc(String(cur.desc)) + "</div>" : "") + "</div></div>");
  if (cur.feels != null) lines.push('<div class="wrow">' + wSvg(WSVG.thermo, false) + '<span>Ощущается как ' + Math.round(Number(cur.feels)) + "\u00b0</span></div>");
  if (cur.wind_ms != null) {
    const g = cur.gusts_ms != null && Number(cur.gusts_ms) > Number(cur.wind_ms) + 1 ? " (порывы " + Math.round(Number(cur.gusts_ms)) + ")" : "";
    lines.push('<div class="wrow">' + wSvg(WSVG.wind, false) + '<span>Ветер ' + Math.round(Number(cur.wind_ms)) + " м/с" + g + "</span></div>");
  }
  if (cur.humidity != null) lines.push('<div class="wrow">' + wSvg(WSVG.drop, false) + '<span>Влажность ' + Math.round(Number(cur.humidity)) + "%</span></div>");
  if (cur.pressure_mm != null) lines.push('<div class="wrow">' + wSvg(WSVG.gauge, false) + '<span>Давление ' + Math.round(Number(cur.pressure_mm)) + " мм рт.ст. " + (cur.pressure_note ? "(" + esc(String(cur.pressure_note)) + ")" : "") + "</span></div>");
  const precip = wo.precip || {};
  if (precip.text && (precip.active || (precip.prob != null && Number(precip.prob) > 0))) lines.push('<div class="wrow">' + wSvg(WSVG.drop, false) + '<span>' + esc(String(precip.text)) + (precip.prob != null ? " (" + Math.round(Number(precip.prob)) + "%)" : "") + "</span></div>");
  const ice = wo.ice || {};
  if (ice.flag) lines.push('<div class="wrow">' + wSvg(WSVG.carIce, false) + '<span>' + esc(String(ice.text)) + "</span></div>");
  const storm = wo.storm || {};
  if (Number(storm.level) >= 1 || Number(storm.kp) >= 3) lines.push('<div class="wrow">' + wSvg(WSVG.bolt, false) + '<span>' + esc(String(storm.text)) + "</span></div>");
  if (wo.sunrise) lines.push('<div class="wrow">' + wSvg(WSVG.sunrise, false) + '<span>Рассвет ' + esc(String(wo.sunrise)) + "</span></div>");
  if (wo.sunset) lines.push('<div class="wrow">' + wSvg(WSVG.sunset, false) + '<span>Закат ' + esc(String(wo.sunset)) + "</span></div>");
  const moon = wo.moon || {};
  if (moon.name) {
    lines.push('<div class="wrow">' + wMoonIcon(Number(moon.frac), !!moon.waxing) + '<span><b>' + esc(String(moon.name)) + "</b>" + (moon.illum != null ? ", освещённость " + Math.round(Number(moon.illum)) + "%" : "") + (moon.waxing ? ", растущая" : ", убывающая") + "</span></div>");
  }
  const days = wo.days || [];
  if (days.length) {
    lines.push('<div class="wdays">');
    for (let i = 0; i < days.length; i++) {
      const d = days[i] || {};
      const mm = d.date || "";
      lines.push('<div class="wday">' + wIconByCode(d.code, false) + '<div class="wdl">' + esc(wDayLabel(i, d.weekday)) + '</div><div class="wdt">' + (d.tmax != null ? Math.round(Number(d.tmax)) + "\u00b0" : "?") + '</div><div class="wdb">' + (d.tmin != null ? Math.round(Number(d.tmin)) + "\u00b0" : "?") + "</div>" + (d.precip_prob != null && Number(d.precip_prob) > 0 ? '<div class="wp">' + Math.round(Number(d.precip_prob)) + "%</div>" : "") + '<div class="wdm">' + esc(mm.slice(8, 10) + "." + mm.slice(5, 7)) + "</div></div>");
    }
    lines.push("</div>");
  }
  lines.push("</div>");
  return lines.join("\n");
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
  t = t.replace(/\[([^\]]+)\]\(bait:\?d=([^)\s]+)\)/g, '<a href="#" data-recipe="$2">$1</a>');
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
  if (el.querySelector(".actions")) return;
  const raw = String(text == null ? "" : text);
  const said = plainForSpeech(weatherSplit(raw).text);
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
    const s = document.createElement("button");
    s.type = "button";
    s.title = "остановить чтение вслух";
    s.textContent = "■ стоп";
    s.onclick = () => { window.bait.voiceStop(); radioDuck("tts", false); };
    box.appendChild(s);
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

function addRadioActions(el) {
  if (!el || el.querySelector(".actions")) return;
  const box = document.createElement("div");
  box.className = "actions radio-actions";
  const mk = (label, title, fn) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = title;
    b.textContent = label;
    b.onclick = fn;
    box.appendChild(b);
    return b;
  };
  mk("▶", "играть радио", () => {
    if (radioCur) radioPlayStation(radioCur, false);
    else if (radioData.stations.length) radioPlayStation(radioData.stations[0], false);
  });
  mk("■", "остановить радио", () => radioStopNow(true));
  mk("⏮", "предыдущая станция", () => radioStep(-1));
  mk("⏭", "следующая станция", () => radioStep(1));
  const recBtn = mk("●", "запись эфира на рабочий стол", () => radioToggleRec());
  recBtn.classList.add("radio-rec-act");
  mk("−", "тише на 10 процентов", () => radioSetVolume(radioVolume - 0.1, true));
  mk("+", "громче на 10 процентов", () => radioSetVolume(radioVolume + 0.1, true));
  mk("все радиостанции", "список всех станций", () => radioOpenAll());
  const now = document.createElement("span");
  now.className = "radio-now";
  now.title = "сейчас играет";
  box.appendChild(now);
  el.appendChild(box);
  updateRadioLabels();
}

// название текущей станции во всех видимых радио-ответах
function updateRadioLabels() {
  const name = radioCur ? radioCur.name : "станция не выбрана";
  for (const el of document.querySelectorAll(".radio-now")) {
    if (el.textContent !== name) el.textContent = name;
    if (el.title !== name) el.title = "сейчас играет: " + name;
  }
  for (const b of document.querySelectorAll(".radio-rec-act")) {
    const label = radioRecActive ? "■" : "●";
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle("on", radioRecActive);
  }
}

function radioOpenAll() {
  voicePanel.classList.remove("on");
  histPanel.classList.remove("on");
  radioPanel.classList.add("on");
  radioInit().then(() => {
    radioGenre = "все";
    radioStylesEl.style.display = "block";
    radioStyleChk.checked = true;
    radioBuildGenres();
    radioBuildList();
  });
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
  res.textContent = " - вызываю…";
  el.appendChild(res);
  chatEl.appendChild(el);
  chatEl.scrollTop = chatEl.scrollHeight;
  return res;
}

function setLastToolResult(text) {
  const tools = chatEl.querySelectorAll(".tool .res");
  if (!tools.length) return;
  const last = tools[tools.length - 1];
  rememberNewsLinks(text);
  const lines = String(text == null ? "" : text).split("\n").filter((l) => l.trim());
  const short = lines.slice(0, 3).join(" ") + (lines.length > 3 ? " …" : "");
  // ссылки [заголовок](адрес) показываем как кликабельные, а не как длинный текст
  last.innerHTML = " - " + inlineMd(short);
}

// ссылки из последнего результата инструмента: чтобы заголовки в ответе
// модели становились ссылками, даже если она переписала или обрезала адрес
let newsLinks = [];
function rememberNewsLinks(text) {
  const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  const arr = [];
  let m;
  const s = String(text == null ? "" : text);
  while ((m = re.exec(s))) arr.push({ t: m[1].trim(), u: m[2] });
  if (arr.length) newsLinks = arr;
}

function fixNewsMarkdown(text) {
  if (!newsLinks.length) return text;
  return String(text)
    .split("\n")
    .map((line) => {
      if (!line.trim() || !/https?:\/\//.test(line) && !newsLinks.some((x) => line.includes(x.t))) return line;
      const existing = line.match(/\[([^\]]+)\]\((https?:\/\/[^)\s]*)\)?/);
      if (existing) {
        const title = existing[1].trim();
        const url = existing[2];
        const full = newsLinks.find(
          (x) => x.u.startsWith(url) || x.t.includes(title) || title.startsWith(x.t.slice(0, 25)),
        );
        if (full) return line.replace(existing[0], `[${full.t}](${full.u})`);
        return line;
      }
      const plain = line.replace(/^\s*\d+[.)]\s*/, "").trim();
      const hit = newsLinks.find((x) => x.t === plain || (plain.length > 15 && x.t.startsWith(plain.slice(0, 15))));
      if (hit) return line.replace(plain, `[${hit.t}](${hit.u})`);
      return line;
    })
    .join("\n");
}

function updateButtons() {
  sendBtn.disabled = busy || !engineReady;
  stopBtn.style.display = busy ? "inline-block" : "none";
  sendBtn.style.display = busy ? "none" : "inline-block";
  micBtn.disabled = !engineReady;
  attachBtn.disabled = busy;
}

// ---------- вложенные файлы ----------
function fmtSize(n) {
  const x = Number(n) || 0;
  if (x >= 1048576) return (x / 1048576).toFixed(1) + " МБ";
  if (x >= 1024) return Math.round(x / 1024) + " КБ";
  return x + " Б";
}

function renderAttach() {
  attachBar.innerHTML = "";
  attachBar.classList.toggle("on", attachFiles.length > 0);
  attachBtn.classList.toggle("on", attachFiles.length > 0);
  attachFiles.forEach((f, i) => {
    const chip = document.createElement("div");
    chip.className = "attach-chip";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = f.name + (f.size ? " · " + fmtSize(f.size) : "");
    name.title = f.path;
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "✕";
    x.title = "убрать";
    x.addEventListener("click", () => {
      attachFiles.splice(i, 1);
      renderAttach();
    });
    chip.appendChild(name);
    chip.appendChild(x);
    attachBar.appendChild(chip);
  });
}

async function pickAttach() {
  if (busy) return;
  try {
    const list = await window.bait.attachPick();
    if (!list || !list.length) return;
    for (const f of list) {
      if (!attachFiles.some((x) => x.path === f.path)) attachFiles.push(f);
    }
    renderAttach();
    if (inputEl && !inputEl.value.trim()) inputEl.focus();
  } catch (e) {
    toast("не получилось прикрепить файл: " + (e.message || e));
  }
}

function addFileButtons(el, file) {
  if (!el || !file) return;
  const box = el.querySelector(".actions") || document.createElement("div");
  box.className = "actions";
  const dl = document.createElement("button");
  dl.type = "button";
  dl.className = "file-act";
  dl.textContent = "Скачать файл";
  dl.addEventListener("click", async () => {
    const r = await window.bait.attachSave(file.path);
    if (r && r.ok) toast("сохранил: " + r.path);
    else if (r && r.error) toast(r.error);
  });
  const open = document.createElement("button");
  open.type = "button";
  open.className = "file-act";
  open.textContent = "Открыть";
  open.addEventListener("click", async () => {
    const r = await window.bait.attachOpen(file.path);
    if (r && r.error) toast(r.error);
  });
  box.appendChild(dl);
  box.appendChild(open);
  if (!box.parentNode) el.appendChild(box);
}

function send() {
  const text = inputEl.value.trim();
  if ((!text && !attachFiles.length) || busy) return;
  rememberSent(text);
  lastSentText = text;
  inputEl.value = "";
  inputEl.style.height = "auto";
  const paths = attachFiles.map((f) => f.path);
  attachFiles = [];
  renderAttach();
  window.bait.chat(text, paths);
}

// ---------- события чата ----------
window.bait.onChat((ev) => {
  if (ev.type === "busy") {
    busy = !!ev.value;
    radioDuck("busy", busy);
    updateButtons();
    return;
  }
  if (ev.type === "user") {
    newsLinks = [];
    const el = addMsg("user", ev.text);
    if (ev.fileNames && ev.fileNames.length) {
      const a = document.createElement("div");
      a.className = "user-attach";
      a.textContent = "📎 " + ev.fileNames.join(", ");
      el.appendChild(a);
    }
    return;
  }
  if (ev.type === "delta") {
    if (!botEl) {
      botEl = addMsg("bot", "");
      botEl.classList.add("empty");
      botRaw = "";
    }
    botRaw += ev.text;
    const sp = weatherSplit(botRaw);
    botEl.innerHTML = (sp.data ? buildWeatherCardHtml(sp.data) + "\n" : "") + mdRender(fixNewsMarkdown(sp.text));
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
    // движок ещё грузится: сообщение не ушло - возвращаем текст в поле ввода
    if (ev.code === "not-ready" && lastSentText) {
      if (!inputEl.value.trim()) setInputText(lastSentText);
      lastSentText = "";
    }
    const el = addMsg("bot", "Ошибка: " + ev.text);
    el.classList.add("err");
    botEl = null;
    botRaw = "";
    return;
  }
  if (ev.type === "final") {
    // ответ пришёл только готовым текстом (без потока) - создаём новое сообщение,
    // иначе он затрёт предыдущий ответ
    if (!botEl) {
      botEl = addMsg("bot", "");
      botEl.classList.add("empty");
      botRaw = "";
    }
    botRaw = ev.text;
    const spf = weatherSplit(botRaw);
    botEl.innerHTML = (spf.data ? buildWeatherCardHtml(spf.data) + "\n" : "") + mdRender(fixNewsMarkdown(spf.text));
    botEl.classList.remove("empty");
    if (!botEl.querySelector(".actions")) {
      if (radioAnswerPending) addRadioActions(botEl);
      else addSpeakBtn(botEl, botRaw);
    }
    botFile = ev.file || null;
    if (botFile) addFileButtons(botEl, botFile);
    chatEl.scrollTop = chatEl.scrollHeight;
    return;
  }
  if (ev.type === "done") {
    if (botEl && botRaw.trim()) {
      const spd = weatherSplit(botRaw);
      botEl.innerHTML = (spd.data ? buildWeatherCardHtml(spd.data) + "\n" : "") + mdRender(fixNewsMarkdown(spd.text));
      if (radioAnswerPending) addRadioActions(botEl);
      else addSpeakBtn(botEl, botRaw);
      if (botFile) addFileButtons(botEl, botFile);
    }
    radioAnswerPending = false;
    botEl = null;
    botRaw = "";
    botFile = null;
    if (activeTab) refreshTabTitle(activeTab);
    return;
  }
  if (ev.type === "radio") {
    radioOnEvent(ev);
    return;
  }
  if (ev.type === "music") {
    musicOnEvent(ev);
    return;
  }
  if (ev.type === "alarm") {
    alarmOnEvent(ev);
    return;
  }
  if (ev.type === "alarm-stop") {
    alarmStopBeep();
    return;
  }
  if (ev.type === "voice-hotkey") {
    startVoiceInput();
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
    radioDuck("tts", true);
    return;
  }
  if (ev.type === "speak_end") {
    if (stateEl.dataset.base) stateEl.textContent = stateEl.dataset.base;
    radioDuck("tts", false);
    return;
  }
});

// ссылки в ответах - в обычный браузер
chatEl.addEventListener("click", (e) => {
  const dish = e.target && e.target.closest ? e.target.closest("a[data-recipe]") : null;
  if (dish) {
    e.preventDefault();
    let name = dish.dataset.recipe || "";
    try { name = decodeURIComponent(name); } catch (err) {}
    if (name && !busy) window.bait.chat("рецепт " + name);
    return;
  }
  const a = e.target && e.target.closest ? e.target.closest("a[data-href]") : null;
  if (!a) return;
  e.preventDefault();
  window.bait.openUrl(a.dataset.href);
});

window.bait.onState(setState);
window.bait.getState().then(setState);

// ---------- ввод ----------
sendBtn.onclick = send;
attachBtn.onclick = pickAttach;
stopBtn.onclick = () => {
  window.bait.stop();
  window.bait.voiceStop();
  if (micBusy) window.bait.voiceCancel();
  // прервали ответ - сразу возвращаем радио на прежнюю громкость,
  // не ждём speak_end от уже убитой озвучки
  radioDuck("busy", false);
  radioDuck("tts", false);
};

// история отправленных сообщений: стрелки ↑ / ↓ в поле ввода (как в терминале)
const sentHistory = [];
const HIST_KEY = "bait.inputHistory";
let histIdx = 0;

function loadSentHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
    if (Array.isArray(saved)) {
      for (const t of saved) if (typeof t === "string" && t.trim()) sentHistory.push(t);
    }
  } catch {}
  if (sentHistory.length > 200) sentHistory.splice(0, sentHistory.length - 200);
  histIdx = sentHistory.length;
}

function saveSentHistory() {
  try {
/* removed mangled localStorage line */
  } catch {}
}

function rememberSent(text) {
  text = String(text || "").trim();
  if (!text) return;
  if (sentHistory[sentHistory.length - 1] !== text) {
    sentHistory.push(text);
    if (sentHistory.length > 200) sentHistory.shift();
    saveSentHistory();
  }
  histIdx = sentHistory.length;
}

function setInputText(text) {
  inputEl.value = text;
  inputEl.style.height = "auto";
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + "px";
  try {
    inputEl.setSelectionRange(text.length, text.length);
  } catch {}
}

loadSentHistory();

inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (text) rememberSent(text);
    send();
    return;
  }
});

// стрелки слушаем на документе: так работает, даже если событие до поля не дошло
document.addEventListener("keydown", (e) => {
  if (document.activeElement !== inputEl) return;
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!sentHistory.length) return;
  if (e.key === "ArrowUp") {
    if (histIdx <= 0) return;
    histIdx--;
    setInputText(sentHistory[histIdx]);
    e.preventDefault();
  } else if (e.key === "ArrowDown") {
    if (histIdx < sentHistory.length - 1) {
      histIdx++;
      setInputText(sentHistory[histIdx]);
      e.preventDefault();
    } else if (histIdx === sentHistory.length - 1) {
      histIdx = sentHistory.length;
      setInputText("");
      e.preventDefault();
    }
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

// ---------- вкладки бесед ----------
const tabsEl = document.getElementById("tabs");
let tabs = [];
let activeTab = null;

function renderTabs() {
  tabsEl.innerHTML = "";
  tabsEl.classList.toggle("empty", tabs.length === 0);
  for (const t of tabs) {
    const b = document.createElement("div");
    b.className = "tab" + (t.id === activeTab ? " on" : "");
    b.title = t.title || "беседа";
    const s = document.createElement("span");
    s.className = "t";
    s.textContent = t.title || "беседа";
    b.appendChild(s);
    const x = document.createElement("span");
    x.className = "x";
    x.textContent = "×";
    x.title = "закрыть вкладку (беседа останется в истории)";
    x.onclick = (e) => {
      e.stopPropagation();
      closeTab(t.id);
    };
    b.appendChild(x);
    b.onclick = () => switchTab(t.id);
    tabsEl.appendChild(b);
  }
  // «+» справа от открытой беседы; если бесед нет - крупный жирный «+» по центру
  const add = document.createElement("div");
  add.id = "newTab";
  add.className = "tab-add" + (tabs.length ? "" : " big");
  add.textContent = "+";
  add.title = "Новый чат";
  add.onclick = newChat;
  tabsEl.appendChild(add);
}

function addTab(id, title) {
  const found = tabs.find((t) => t.id === id);
  if (found) {
    if (title && found.title !== title) found.title = title;
  } else {
    tabs.push({ id, title: title || "беседа" });
  }
  activeTab = id;
  renderTabs();
}

async function refreshTabTitle(id) {
  const list = await window.bait.sessionsList();
  const s = (list || []).find((x) => x.id === id);
  const t = tabs.find((x) => x.id === id);
  if (s && t && s.title && s.title !== t.title) {
    t.title = s.title;
    renderTabs();
  }
}

async function switchTab(id) {
  if (id === activeTab) return;
  if (busy) {
    addMsg("bot", "Подожди, я ещё отвечаю - потом переключись на другую вкладку.");
    return;
  }
  const r = await window.bait.sessionOpen(id);
  if (!r || !r.ok) return;
  activeTab = id;
  renderTabs();
  renderHistory(r.messages);
  inputEl.focus();
}

function closeTab(id) {
  tabs = tabs.filter((t) => t.id !== id);
  if (activeTab === id) {
    const last = tabs[tabs.length - 1];
    if (last) {
      activeTab = null;
      switchTab(last.id);
    } else {
      activeTab = null;
      clearChatForHistory();
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = "Вкладки закрыты. Нажми «+», чтобы начать беседу.";
      chatEl.appendChild(hint);
      hasMessages = false;
    }
  }
  renderTabs();
}

async function newChat() {
  if (busy) window.bait.stop();
  const r = await window.bait.newChat();
  const id = (r && r.id) || String(Date.now());
  clearChatForHistory();
  addTab(id, "новая беседа");
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Новый чат. Спроси что-нибудь.";
  chatEl.appendChild(hint);
  inputEl.focus();
}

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
  chatEl.innerHTML = "";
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
      tabs = tabs.filter((t) => t.id !== s.id);
      if (activeTab === s.id) activeTab = null;
      if (s.id === cur.id) {
        clearChatForHistory();
        botEl = null;
        botRaw = "";
      }
      renderTabs();
      openHist();
      if (r && r.list === undefined) return;
    };
    item.onclick = async () => {
      const r = await window.bait.sessionOpen(s.id);
      if (!r || !r.ok) return;
      addTab(s.id, s.title);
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

// при старте показываем последнюю беседу и заводим для неё вкладку
renderTabs();
Promise.all([window.bait.sessionsCurrent(), window.bait.sessionsList()]).then(([cur, list]) => {
  if (!cur || !cur.id) return;
  const info = (list || []).find((s) => s.id === cur.id);
  addTab(cur.id, (info && info.title) || "беседа");
  if (cur.messages && cur.messages.length) renderHistory(cur.messages);
});
document.getElementById("openLogBtn").onclick = () => window.bait.openLog();
document.getElementById("quit").onclick = () => window.bait.quit();
async function startVoiceInput() {
  if (micBtn.disabled) return;
  if (micBusy) {
    await window.bait.voiceCancel();
    return;
  }
  if (busy) {
    addMsg("bot", "Подожди, я ещё отвечаю - потом нажми «Голос».");
    return;
  }
  micBusy = true;
  micBtn.classList.add("rec");
  micBtn.textContent = "Слушаю…";
  // пока идёт запись - радио и музыка уходят в 3%, иначе Байт слышит песню, а не пользователя
  radioDuck("mic", true);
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
    // небольшая задержка: распознанный текст уходит в ответ, и приглушение
    // подхватывает уже состояние «busy» - провала громкости между ними нет
    setTimeout(() => radioDuck("mic", false), 400);
  }
}
document.getElementById("mic").onclick = startVoiceInput;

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
  voiceNote.textContent = isSilero
    ? "Нейроголос: ползунок скорости тоже работает - темп меняется лёгким сдвигом."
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
  if (updatesOnChk) updatesOnChk.checked = !s || s.updatesOn !== false;
  if (autostartChk) autostartChk.checked = !!(s && s.autostart);
  histPanel.classList.remove("on");
  voicePanel.classList.add("on");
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
  ttsBtn.title = voiceOn ? "озвучка включена - нажми, чтобы выключить" : "читать ответы вслух";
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
  if (!voiceOn) { window.bait.voiceStop(); radioDuck("tts", false); }
};

// ---------- обновления ----------
const appVerEl = document.getElementById("appVer");
const feedInput = document.getElementById("feedInput");
const updatesOnChk = document.getElementById("updatesOn");
const autostartChk = document.getElementById("autostartOn");
const updateNote = document.getElementById("updateNote");
const updateCheckBtn = document.getElementById("updateCheck");
const updateDlBtn = document.getElementById("updateDownload");
let updateUrl = "";

window.bait.updateVersion().then((v) => {
  appVerEl.textContent = v || "-";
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
      "есть версия " + r.latest + " (сейчас " + r.current + ")" + (r.notes ? " - " + r.notes : "");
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
  const r = await window.bait.updatesCheck();
  const hasUpd = (r && r.app && r.app.available) || (r && r.components && r.components.length);
  if (hasUpd) {
    updateNote.textContent = "есть обновления - смотри окно";
    showUpdates(r);
    return;
  }
  updateNote.className = "note";
  updateNote.textContent =
    "новых версий нет" + (r && r.errors && r.errors.length ? " (не удалось проверить: " + r.errors.join("; ") + ")" : "");
};

updateDlBtn.onclick = () => {
  if (updateUrl) window.bait.updateOpen(updateUrl);
};

if (updatesOnChk) {
  updatesOnChk.onchange = () => window.bait.settingsSet({ updatesOn: !!updatesOnChk.checked });
}

// автозапуск: галочка в настройках
if (autostartChk) {
  window.bait.settingsGet().then((s) => {
    autostartChk.checked = !!(s && s.autostart);
  });
  autostartChk.onchange = async () => {
    const r = await window.bait.settingsSet({ autostart: !!autostartChk.checked });
    if (r && typeof r.autostart === "boolean") autostartChk.checked = r.autostart;
  };
}

// ---------- окно обновлений при запуске ----------
const updModal = document.getElementById("updModal");
const updTitle = document.getElementById("updTitle");
const updSub = document.getElementById("updSub");
const updList = document.getElementById("updList");
const updApply = document.getElementById("updApply");
const updLater = document.getElementById("updLater");
const updProgressWrap = document.getElementById("updProgressWrap");
const updPText = document.getElementById("updPText");
const updPPct = document.getElementById("updPPct");
const updPBar = document.getElementById("updPBar");
let updReq = { app: false, components: [] };
let updBusy = false;

function mbText(n) {
  return n ? Math.round(n / 1048576) + " МБ" : "";
}

// описание обновления: строки «# Заголовок» - подзаголовки, «- пункт» - список
function renderUpdNotes(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const out = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^#+\s+/.test(line)) {
      closeList();
      out.push('<div class="upd-h">' + esc(line.replace(/^#+\s+/, "")) + "</div>");
      continue;
    }
    if (/^[-•*]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul class="upd-ul">');
        inList = true;
      }
      out.push("<li>" + esc(line.replace(/^[-•*]\s+/, "")) + "</li>");
      continue;
    }
    closeList();
    out.push('<div class="upd-p">' + esc(line) + "</div>");
  }
  closeList();
  return out.join("");
}

function showUpdates(r) {
  if (!r || updBusy) return;
  const items = [];
  updReq = { app: false, components: [] };
  if (r.app && r.app.available) {
    updReq.app = true;
    const notes = String(r.app.notes || "");
    const notesHaveInstall = /установится поверх/i.test(notes);
    const sizeLine = r.app.size ? '<div class="v upd-size">Скачать из интернета: ' + mbText(r.app.size) + "</div>" : "";
    items.push(
      '<div class="upd-item"><div class="t">Байт: ' +
        esc(r.app.current) +
        " → " +
        esc(r.app.latest) +
        "</div>" +
        sizeLine +
        (notes ? '<div class="v upd-notes">' + renderUpdNotes(notes) + "</div>" : "") +
        (notesHaveInstall ? "" : '<div class="v">программа установится поверх, беседы и настройки сохранятся</div>') +
        "</div>",
    );
  }
  for (const c of r.components || []) {
    updReq.components.push(c.id);
    const parts = c.parts
      .map(
        (p) =>
          (p.title ? esc(p.title) + ": " : "") +
          esc(p.from) +
          " → <b>" +
          esc(p.to) +
          "</b>" +
          (p.size ? " (" + mbText(p.size) + ")" : ""),
      )
      .join("<br>");
    items.push('<div class="upd-item"><div class="t">' + esc(c.title) + '</div><div class="v">' + parts + "</div></div>");
  }
  if (!items.length) return;
  updTitle.textContent = "Доступны обновления";
  updSub.textContent = "Можно обновить сейчас или отложить до следующего запуска.";
  updList.innerHTML = items.join("");
  updProgressWrap.style.display = "none";
  updPBar.style.width = "0%";
  updApply.disabled = false;
  updLater.disabled = false;
  updApply.textContent = "Обновить";
  updModal.classList.add("on");
}

function hideUpdates() {
  updModal.classList.remove("on");
}

updLater.onclick = () => {
  window.bait.updatesDismiss();
  hideUpdates();
};

updApply.onclick = async () => {
  if (updBusy) return;
  updBusy = true;
  updApply.disabled = true;
  updLater.disabled = true;
  updApply.textContent = "Обновляю…";
  updProgressWrap.style.display = "block";
  updPText.textContent = "подготовка…";
  updPPct.textContent = "";
  updPBar.style.width = "0%";
  const r = await window.bait.updatesApply(updReq);
  // часть обновилась, часть нет: не заставляем жать «Обновить» ради уже готового,
  // в следующий раз докачаем только то, что не получилось
  if (r && r.failed && r.failed.length) {
    updBusy = false;
    updApply.disabled = false;
    updLater.disabled = false;
    updApply.textContent = "Повторить";
    updReq = { app: false, components: r.failed.map((f) => f.id) };
    const doneText = r.components && r.components.length ? "Обновлено: " + r.components.join(", ") + ". " : "";
    updSub.textContent = doneText + "Не получилось: " + (r.error || "неизвестная ошибка");
    return;
  }
  if (!r || !r.ok) {
    updBusy = false;
    updApply.disabled = false;
    updLater.disabled = false;
    updApply.textContent = "Обновить";
    updSub.textContent = "Не удалось обновить: " + ((r && r.error) || "неизвестная ошибка");
    return;
  }
  // при обновлении программы Байт закроется сам и откроется заново
  if (!r.app) {
    updSub.textContent = "Готово, перезапускаю Байт…";
    updPText.textContent = "перезапуск";
    updPBar.style.width = "100%";
  }
};

window.bait.onUpdatesAvailable(showUpdates);
window.bait.onUpdateProgress((pr) => {
  if (!pr) return;
  updProgressWrap.style.display = "block";
  const title = pr.title || "обновление";
  const pct = Number.isFinite(pr.pct) ? pr.pct : 0;
  // показываем, сколько уже скачано и с какой скоростью: по одному проценту
  // непонятно, идёт ли загрузка или всё встало
  const parts = [];
  if (pr.total > 0) parts.push(Math.round(pr.got / 1048576) + " из " + Math.round(pr.total / 1048576) + " МБ");
  const mbps = pr.kind === "app" ? Number(pr.speed) / 1048576 : Number(pr.speed);
  if (mbps > 0.05) parts.push(mbps.toFixed(1).replace(".", ",") + " МБ/с");
  updPText.textContent = (pr.text ? title + ": " + pr.text : title) + (parts.length ? " · " + parts.join(" · ") : "");
  updPPct.textContent = pct ? pct + "%" : "";
  updPBar.style.width = Math.max(0, Math.min(100, pct)) + "%";
});

// ---------- порядок кнопок в шапке (перетаскивание мышкой) ----------
const BTN_IDS = ["cuisineBtn", "radioBtn", "musicBtn", "tts", "voiceCfg", "histBtn", "quit"];
let dragId = null;

function headerButtons() {
  return Array.from(document.querySelectorAll("header button[id]"));
}

function applyBtnOrder(order) {
  if (!Array.isArray(order) || !order.length) return;
  const header = document.querySelector("header");
  const byId = new Map(headerButtons().map((b) => [b.id, b]));
  // в старых настройках новых кнопок нет - ставим их первыми, а не в конец
  let full = order.slice();
  if (!full.includes("radioBtn")) full = ["radioBtn", ...full];
  if (!full.includes("musicBtn")) full = ["musicBtn", ...full];
  if (!full.includes("cuisineBtn")) full = ["cuisineBtn", ...full];
  for (const id of full) {
    const b = byId.get(id);
    if (b) header.appendChild(b);
  }
  // кнопки, которых не было в сохранённом списке, остаются в конце
  for (const b of headerButtons()) if (!full.includes(b.id)) header.appendChild(b);
}

function saveBtnOrder() {
  const order = headerButtons().map((b) => b.id).filter((id) => BTN_IDS.includes(id));
  window.bait.settingsSet({ btnOrder: order });
}

for (const b of headerButtons()) {
  if (!BTN_IDS.includes(b.id)) continue;
  b.draggable = true;
  b.classList.add("drag");
  b.addEventListener("dragstart", (e) => {
    dragId = b.id;
    b.classList.add("dragging");
    try {
      e.dataTransfer.setData("text/plain", b.id);
      e.dataTransfer.effectAllowed = "move";
    } catch {}
  });
  b.addEventListener("dragend", () => {
    b.classList.remove("dragging");
    dragId = null;
    saveBtnOrder();
  });
  b.addEventListener("dragover", (e) => {
    if (!dragId || dragId === b.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });
  b.addEventListener("drop", (e) => {
    e.preventDefault();
    const src = dragId || e.dataTransfer.getData("text/plain");
    if (!src || src === b.id) return;
    const header = document.querySelector("header");
    const moved = document.getElementById(src);
    if (!moved) return;
    // если тащим вправо - ставим после цели, влево - перед целью
    const srcOrder = headerButtons().map((x) => x.id);
    const from = srcOrder.indexOf(src);
    const to = srcOrder.indexOf(b.id);
    if (from < to) header.insertBefore(moved, b.nextSibling);
    else header.insertBefore(moved, b);
    saveBtnOrder();
  });
}

// сброс мимо кнопок (левее первой или правее последней) - тоже перенос
function insertByPoint(x) {
  const header = document.querySelector("header");
  const moved = document.getElementById(dragId);
  if (!moved) return;
  const btns = headerButtons().filter((b) => b !== moved);
  if (!btns.length) {
    header.appendChild(moved);
    saveBtnOrder();
    return;
  }
  const first = btns[0];
  const last = btns[btns.length - 1];
  const fr = first.getBoundingClientRect();
  const lr = last.getBoundingClientRect();
  if (x < fr.left + fr.width / 2) {
    header.insertBefore(moved, first);
  } else if (x > lr.left + lr.width / 2) {
    header.insertBefore(moved, last.nextSibling);
  } else {
    let target = first;
    for (const b of btns) {
      const r = b.getBoundingClientRect();
      if (x > r.left + r.width / 2) target = b;
    }
    header.insertBefore(moved, target.nextSibling);
  }
  saveBtnOrder();
}

{
  const header = document.querySelector("header");
  header.addEventListener("dragover", (e) => {
    if (!dragId) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = "move";
    } catch {}
  });
  header.addEventListener("drop", (e) => {
    if (!dragId) return;
    // над кнопкой свой обработчик, не мешаем
    if (e.target.closest && e.target.closest("button[id]")) return;
    e.preventDefault();
    insertByPoint(e.clientX);
  });
}


window.bait.settingsGet().then((s) => applyBtnOrder((s && s.btnOrder) || []));

// ---------- порядок кнопок внизу: «Файл» и «Голос» (перетаскивание) ----------
const FOOTER_IDS = ["attach", "mic"];
let footerDragId = null;

function footerButtons() {
  return FOOTER_IDS.map((id) => document.getElementById(id)).filter(Boolean);
}

function applyFooterOrder(order) {
  if (!Array.isArray(order) || order.length < 2) return;
  const first = document.getElementById(order[0]);
  const second = document.getElementById(order[1]);
  if (!first || !second || first === second) return;
  if (!FOOTER_IDS.includes(first.id) || !FOOTER_IDS.includes(second.id)) return;
  if (!first.parentNode || !second.parentNode) return;
  first.parentNode.insertBefore(first, second);
}

function saveFooterOrder() {
  window.bait.settingsSet({ footerOrder: footerButtons().map((b) => b.id) });
}

function swapNodes(a, b) {
  if (!a || !b || a === b) return;
  const mark = document.createComment("swap");
  b.parentNode.insertBefore(mark, b);
  a.parentNode.insertBefore(b, a);
  mark.parentNode.insertBefore(a, mark);
  mark.remove();
}

for (const b of footerButtons()) {
  b.draggable = true;
  b.classList.add("drag");
  b.addEventListener("dragstart", (e) => {
    footerDragId = b.id;
    b.classList.add("dragging");
    try {
      e.dataTransfer.setData("text/plain", b.id);
      e.dataTransfer.effectAllowed = "move";
    } catch {}
  });
  b.addEventListener("dragend", () => {
    b.classList.remove("dragging");
    footerDragId = null;
    saveFooterOrder();
  });
  b.addEventListener("dragover", (e) => {
    if (!footerDragId || footerDragId === b.id) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = "move";
    } catch {}
  });
  b.addEventListener("drop", (e) => {
    e.preventDefault();
    const srcId = footerDragId || e.dataTransfer.getData("text/plain");
    if (!srcId || srcId === b.id || !FOOTER_IDS.includes(srcId)) return;
    const srcEl = document.getElementById(srcId);
    if (!srcEl) return;
    swapNodes(srcEl, b);
    saveFooterOrder();
  });
}

window.bait.settingsGet().then((s) => applyFooterOrder((s && s.footerOrder) || []));

// ---------- правая кнопка: «Копировать» ровно выделенный кусок ----------
(function contextMenu() {
  const menu = document.getElementById("ctxmenu");
  const toastEl = document.getElementById("toast");
  if (!menu) return;
  const btnCut = document.getElementById("ctxCut");
  const copySel = document.getElementById("ctxCopySel");
  const btnPaste = document.getElementById("ctxPaste");
  const btnSelectAll = document.getElementById("ctxSelectAll");
  const copyAll = document.getElementById("ctxCopyAll");
  const sep = document.getElementById("ctxSep");
  let selText = "";
  let wholeText = "";
  let fieldEl = null; // поле ввода, где нажали правую кнопку
  let fieldRange = [0, 0]; // курсор/выделение в этом поле на момент клика
  let toastTimer = 0;

  function toast(msg, ms) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), ms || 1400);
  }

  function hide() {
    menu.style.display = "none";
  }

  // ближайшее поле ввода под курсором
  function fieldAt(target) {
    let el = target;
    while (el && el !== document.body) {
      if ((el.tagName === "TEXTAREA" || el.tagName === "INPUT") && typeof el.selectionStart === "number") return el;
      el = el.parentElement;
    }
    return null;
  }

  // выделение мышкой в тексте или в поле ввода
  function currentSelection() {
    if (fieldEl && typeof fieldEl.selectionStart === "number") {
      const s = String(fieldEl.value || "").slice(fieldEl.selectionStart, fieldEl.selectionEnd);
      if (s) return s;
    }
    const a = document.activeElement;
    if (a && (a.tagName === "TEXTAREA" || a.tagName === "INPUT") && typeof a.selectionStart === "number") {
      const s = String(a.value || "").slice(a.selectionStart, a.selectionEnd);
      if (s) return s;
    }
    const sel = window.getSelection ? window.getSelection() : null;
    return sel ? String(sel.toString()) : "";
  }

  // весь текст сообщения, без кнопок «прослушать/копировать»
  function msgTextAt(target) {
    const el = target && target.closest ? target.closest(".msg") : null;
    if (!el) return "";
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".actions").forEach((n) => n.remove());
    return String(clone.innerText || clone.textContent || "").replace(/\s+$/, "");
  }

  function place(x, y) {
    menu.style.display = "block";
    const r = menu.getBoundingClientRect();
    let left = x;
    let top = y;
    if (left + r.width > window.innerWidth - 6) left = window.innerWidth - r.width - 6;
    if (top + r.height > window.innerHeight - 6) top = y - r.height - 4;
    menu.style.left = Math.max(4, left) + "px";
    menu.style.top = Math.max(4, top) + "px";
  }

  async function copy(text, what) {
    if (!text) return;
    try {
      await window.bait.clipboardWrite(text);
      toast(what === "all" ? "сообщение скопировано" : "выделенное скопировано");
    } catch (e) {
      toast("не получилось скопировать");
    }
  }

  // вставка в поле ввода: заменяет выделение, ставит курсор после вставленного
  function insertIntoField(text) {
    const el = fieldEl;
    if (!el) return false;
    const s = String(text || "");
    el.focus();
    const len = el.value.length;
    const start = Math.max(0, Math.min(fieldRange[0] || 0, len));
    const end = Math.max(start, Math.min(fieldRange[1] || start, len));
    if (typeof el.setRangeText === "function") {
      el.setRangeText(s, start, end, "end");
    } else {
      el.value = el.value.slice(0, start) + s + el.value.slice(end);
      const pos = start + s.length;
      el.setSelectionRange(pos, pos);
    }
    fieldRange = [start + s.length, start + s.length];
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }

  async function readClipboard() {
    try {
      if (window.bait && typeof window.bait.clipboardRead === "function") return await window.bait.clipboardRead();
    } catch {}
    try {
      if (navigator.clipboard && navigator.clipboard.readText) return await navigator.clipboard.readText();
    } catch {}
    return "";
  }

  document.addEventListener("contextmenu", (e) => {
    fieldEl = fieldAt(e.target);
    if (fieldEl) fieldRange = [fieldEl.selectionStart || 0, fieldEl.selectionEnd || 0];
    // запоминаем выделение сразу: клик по меню его сбрасывает
    selText = currentSelection();
    wholeText = msgTextAt(e.target);
    const hasSel = !!selText.trim();
    const inField = !!fieldEl;
    btnCut.style.display = inField && hasSel ? "" : "none";
    btnPaste.style.display = inField ? "" : "none";
    btnSelectAll.style.display = inField ? "" : "none";
    copySel.disabled = !hasSel;
    copySel.textContent = hasSel ? "Копировать" : "Копировать (нет выделения)";
    copyAll.style.display = wholeText.trim() ? "" : "none";
    if (sep) sep.style.display = wholeText.trim() ? "" : "none";
    e.preventDefault();
    place(e.clientX, e.clientY);
  });

  copySel.addEventListener("click", () => {
    const t = selText;
    hide();
    copy(t, "sel");
  });

  btnCut.addEventListener("click", () => {
    const t = selText;
    hide();
    if (!t || !fieldEl) return;
    copy(t, "sel");
    insertIntoField("");
  });

  btnPaste.addEventListener("click", async () => {
    hide();
    if (!fieldEl) return;
    const text = await readClipboard();
    if (!text) {
      toast("буфер обмена пуст");
      return;
    }
    if (insertIntoField(text)) toast("вставлено");
  });

  btnSelectAll.addEventListener("click", () => {
    hide();
    if (!fieldEl) return;
    fieldEl.focus();
    if (typeof fieldEl.select === "function") fieldEl.select();
  });

  copyAll.addEventListener("click", () => {
    const t = wholeText;
    hide();
    copy(t, "all");
  });

  document.addEventListener(
    "mousedown",
    (e) => {
      if (!menu.contains(e.target)) hide();
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  window.addEventListener("blur", hide);
  window.addEventListener("resize", hide);
  chatEl.addEventListener("scroll", hide, true);
})();

// ---------- радио ----------
const radioBtnEl = document.getElementById("radioBtn");
const radioPanel = document.getElementById("radioPanel");
const radioNowEl = document.getElementById("radioNow");
const radioSubEl = document.getElementById("radioSub");
const radioPlayBtn = document.getElementById("radioPlay");
const radioStopBtn = document.getElementById("radioStop");
const radioPrevBtn = document.getElementById("radioPrev");
const radioNextBtn = document.getElementById("radioNext");
const radioVolEl = document.getElementById("radioVol");
const radioVolValEl = document.getElementById("radioVolVal");
const radioStyleChk = document.getElementById("radioStyleChk");
const radioStylesEl = document.getElementById("radioStyles");
const radioGenresEl = document.getElementById("radioGenres");
const radioListEl = document.getElementById("radioList");
const radioRecBtn = document.getElementById("radioRec");
const radioRecTimeEl = document.getElementById("radioRecTime");

const radioAudio = new Audio();
radioAudio.preload = "none";

// ---------- HLS (m3u8) через hls.js: Chromium сам HLS не играет ----------
function mediaClearHls(el) {
  if (!el || !el._hls) return;
  try { el._hls.destroy(); } catch (e) {}
  el._hls = null;
}

// ставит адрес в <audio>: обычный mp3/aac - как раньше, m3u8 - через hls.js
function mediaSetSrc(el, url) {
  mediaClearHls(el);
  const isHls = /\.m3u8(\?|#|$)/i.test(String(url || ""));
  if (!isHls) {
    el.src = url;
    el.load();
    return "direct";
  }
  const Hls = window.Hls;
  if (!Hls || !Hls.isSupported()) return "no-hls";
  try {
    const h = new Hls({ maxBufferLength: 20, enableWorker: true });
    el._hls = h;
    h.on(Hls.Events.ERROR, (ev, data) => {
      if (data && data.fatal) console.warn("hls:", data.type, data.details);
    });
    h.loadSource(url);
    h.attachMedia(el);
    h.on(Hls.Events.MANIFEST_PARSED, () => { el.play().catch(() => {}); });
    return "hls";
  } catch (e) {
    mediaClearHls(el);
    return "error";
  }
}
let radioData = { stations: [], genres: [] };
let radioLoaded = false;
let radioCur = null;
let radioPlaying = false;
let radioAnswerPending = false;
let radioVolume = 0.8;
let radioGenre = "поп";

// запись эфира
let radioRecActive = false;
let radioRecTick = 0;
let radioRecStartTs = 0;
const radioRecToastEl = document.getElementById("toast");
let radioRecToastTimer = 0;
function radioRecToast(msg, ms) {
  if (!radioRecToastEl) return;
  radioRecToastEl.textContent = msg;
  radioRecToastEl.classList.add("on");
  clearTimeout(radioRecToastTimer);
  radioRecToastTimer = setTimeout(() => radioRecToastEl.classList.remove("on"), ms || 1400);
}
function recClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
}
function paintRecState() {
  if (radioRecBtn) {
    radioRecBtn.classList.toggle("on", radioRecActive);
    radioRecBtn.textContent = radioRecActive ? "■" : "●";
  }
  if (typeof updateRadioLabels === "function") updateRadioLabels();
}
function startRecTimer() {
  stopRecTimer();
  const upd = () => {
    if (!radioRecActive) return;
    const sec = Math.max(0, Math.floor((Date.now() - radioRecStartTs) / 1000));
    if (radioRecTimeEl) radioRecTimeEl.textContent = "REC " + recClock(sec);
  };
  upd();
  radioRecTick = setInterval(upd, 1000);
}
function stopRecTimer() {
  if (radioRecTick) {
    clearInterval(radioRecTick);
    radioRecTick = 0;
  }
  if (radioRecTimeEl) radioRecTimeEl.textContent = "";
}
async function radioToggleRec() {
  if (radioRecActive) {
    try {
      const r = await window.bait.radioRecStop();
      radioRecActive = false;
      stopRecTimer();
      paintRecState();
      if (r && r.ok) {
        radioRecToast("Запись сохранена на рабочий стол: " + r.name, 3200);
      } else {
        radioRecToast("Запись остановлена", 2000);
      }
    } catch (e) {
      radioRecActive = false;
      stopRecTimer();
      paintRecState();
    }
    return;
  }
  if (!radioCur || !radioCur.url) {
    radioRecToast("Сначала включи радиостанцию", 2200);
    return;
  }
  try {
    const r = await window.bait.radioRecStart(radioCur.url, radioCur.name);
    if (r && r.ok) {
      radioRecActive = true;
      radioRecStartTs = r.startedAt || Date.now();
      startRecTimer();
      paintRecState();
      radioRecToast("Идёт запись эфира", 1800);
    } else {
      radioRecToast("Не удалось начать запись", 2400);
    }
  } catch (e) {
    radioRecToast("Не удалось начать запись", 2400);
  }
}

function radioStationById(id) {
  return (radioData.stations || []).find((s) => s.id === id) || null;
}

// ---------- своё радио: пользователь вставляет адрес потока ----------
let customStations = []; // хранится в settings.json (customStations)

const radioCustomUrlEl = document.getElementById("radioCustomUrl");
const radioCustomPlayBtn = document.getElementById("radioCustomPlay");
const radioCustomSaveBtn = document.getElementById("radioCustomSaveBtn");
const radioCustomFormEl = document.getElementById("radioCustomForm");
const radioCustomNameEl = document.getElementById("radioCustomName");
const radioCustomGenreEl = document.getElementById("radioCustomGenre");
const radioCustomOkBtn = document.getElementById("radioCustomOk");
const radioCustomCancelBtn = document.getElementById("radioCustomCancel");
const radioCustomListEl = document.getElementById("radioCustomList");

function radioTip(msg, ms) {
  radioRecToast(msg, ms || 2200);
}

// свои станции подмешиваются к встроенным (метка custom)
function radioCustomMerge() {
  const own = customStations.map((s) => ({ id: s.id, name: s.name, genre: s.genre, url: s.url, custom: true }));
  const genres = (radioData.genres || []).slice();
  for (const s of own) if (s.genre && genres.indexOf(s.genre) < 0) genres.push(s.genre);
  radioData.genres = genres;
  radioData.stations = (radioData.stations || []).filter((s) => !s.custom).concat(own);
}

function radioBuildCustomList() {
  if (!radioCustomListEl) return;
  radioCustomListEl.innerHTML = "";
  for (const s of customStations) {
    const row = document.createElement("div");
    row.className = "myRow";
    const play = document.createElement("button");
    play.type = "button";
    play.className = "myPlay";
    play.textContent = s.name;
    play.title = s.url;
    play.onclick = () => radioPlayStation(radioStationById(s.id) || s);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "myDel";
    del.textContent = "✕";
    del.title = "удалить станцию";
    del.onclick = () => radioCustomRemove(s.id);
    row.appendChild(play);
    row.appendChild(del);
    radioCustomListEl.appendChild(row);
  }
}

function radioCustomApply() {
  radioCustomMerge();
  radioBuildList();
  radioBuildCustomList();
}

async function radioCustomSave() {
  let res = null;
  try {
    res = await window.bait.settingsSet({ customStations });
  } catch (e) {}
  if (res && Array.isArray(res.customStations)) customStations = res.customStations;
  return res;
}

function radioCustomUrlOk() {
  const url = ((radioCustomUrlEl && radioCustomUrlEl.value) || "").trim();
  if (!/^https?:\/\/\S+$/i.test(url)) {
    radioTip("Нужен адрес вида https://… (m3u8 или mp3)", 2600);
    return "";
  }
  return url;
}

function radioCustomPlay() {
  const url = radioCustomUrlOk();
  if (!url) return;
  radioPlayStation({ id: "my-temp", name: "своё радио", genre: "своё", url, custom: true }, false);
  radioTip("Включаю своё радио");
}

function radioCustomOpenForm() {
  const url = radioCustomUrlOk();
  if (!url) return;
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch (e) {}
  radioCustomNameEl.value = host || "Своё радио";
  radioCustomGenreEl.innerHTML = "";
  for (const g of radioData.genres || []) {
    const o = document.createElement("option");
    o.value = g;
    o.textContent = g;
    radioCustomGenreEl.appendChild(o);
  }
  radioCustomGenreEl.value = "поп";
  radioCustomFormEl.style.display = "block";
  try {
    radioCustomNameEl.focus();
    radioCustomNameEl.select();
  } catch (e) {}
}

async function radioCustomAdd() {
  const url = radioCustomUrlOk();
  if (!url) return;
  const name = String(radioCustomNameEl.value || "").trim().slice(0, 60) || "Своё радио";
  const genre = radioCustomGenreEl.value || "поп";
  // сначала убеждаемся, что поток живой - иначе не сохраняем
  if (radioCustomOkBtn) radioCustomOkBtn.disabled = true;
  radioTip("Проверяю поток…", 6000);
  let chk = null;
  try {
    chk = await window.bait.radioCheck(url);
  } catch (e) {
  } finally {
    if (radioCustomOkBtn) radioCustomOkBtn.disabled = false;
  }
  if (chk && chk.ok === false) {
    radioTip("Не сохранил: " + (chk.reason || "поток не отвечает"), 5000);
    return;
  }
  const id = "my-" + Date.now().toString(36);
  customStations = customStations.concat([{ id, name, genre, url }]);
  await radioCustomSave();
  radioCustomFormEl.style.display = "none";
  radioGenre = genre;
  radioCustomApply();
  radioBuildGenres();
  const st = radioStationById(id);
  if (st) radioPlayStation(st, false);
  radioTip("«" + name + "» добавлена в раздел «" + genre + "»", 2800);
}

async function radioCustomRemove(id) {
  const gone = customStations.find((s) => s.id === id);
  customStations = customStations.filter((s) => s.id !== id);
  await radioCustomSave();
  if (radioCur && radioCur.id === id) radioStopNow(false);
  radioCustomApply();
  radioBuildGenres();
  if (gone) radioTip("Станция «" + gone.name + "» удалена");
}

function radioCustomInit() {
  if (radioCustomPlayBtn) radioCustomPlayBtn.onclick = radioCustomPlay;
  if (radioCustomSaveBtn) radioCustomSaveBtn.onclick = radioCustomOpenForm;
  if (radioCustomOkBtn) radioCustomOkBtn.onclick = radioCustomAdd;
  if (radioCustomCancelBtn) radioCustomCancelBtn.onclick = () => { radioCustomFormEl.style.display = "none"; };
  if (radioCustomUrlEl) {
    radioCustomUrlEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        radioCustomPlay();
      }
    });
  }
}
radioCustomInit();

function paintRadio() {
  const st = radioCur;
  radioNowEl.textContent = st ? st.name : "станция не выбрана";
  radioSubEl.textContent = st
    ? (radioPlaying ? "играет · " + (st.genre || "") : "пауза · " + (st.genre || ""))
    : "включи и слушай";
  radioPlayBtn.textContent = radioPlaying ? "⏸" : "▶";
  radioPlayBtn.classList.toggle("on", radioPlaying);
  radioBtnEl.classList.toggle("on", radioPlaying);
  for (const b of radioListEl.querySelectorAll("button")) {
    b.classList.toggle("on", b.dataset.id === (st && st.id));
  }
  if (typeof updateRadioLabels === "function") updateRadioLabels();
}

// ---------- приглушение эфира на время ответа и речи Байта ----------
// Раньше радио играло в полную силу одновременно с голосом Байта - два звука
// накладывались, и не было слышно ни того, ни другого. Теперь на время, пока
// Байт думает над ответом и пока говорит, эфир уходит почти в ноль, а после
// возвращается ровно на тот уровень громкости, который был у пользователя.
const RADIO_DUCK_VOLUME = 0.03; // «еле слышно», но поток не замолкает
let radioDuckBusy = false; // идёт ответ: движок получает запрос и работает
let radioDuckTts = false; // Байт сейчас говорит (озвучка)
let radioDuckMic = false; // идёт запись голоса: пользователь диктует запрос
let radioDuckTimer = 0; // страховка: не держим тишину дольше 5 минут

function radioIsDucked() {
  return radioDuckBusy || radioDuckTts || radioDuckMic;
}

function radioApplyVolume() {
  // ползунок и сохранённая громкость всегда показывают «настоящий» уровень
  // пользователя, а сам поток приглушаем отдельно - поэтому возврат точный
  radioAudio.volume = radioIsDucked() ? Math.min(radioVolume, RADIO_DUCK_VOLUME) : radioVolume;
  const pct = Math.round(radioVolume * 100);
  radioVolEl.value = String(pct);
  radioVolValEl.textContent = String(pct);
  // музыка приглушается вместе с радио: Байт говорит - песня не перебивает
  try {
    if (typeof musicApplyVolume === "function") musicApplyVolume();
  } catch {}
}

function radioDuck(kind, on) {
  if (kind === "busy") radioDuckBusy = !!on;
  else if (kind === "mic") radioDuckMic = !!on;
  else radioDuckTts = !!on;
  radioApplyVolume();
  if (radioIsDucked()) {
    clearTimeout(radioDuckTimer);
    radioDuckTimer = setTimeout(() => {
      radioDuckBusy = false;
      radioDuckTts = false;
      radioDuckMic = false;
      radioApplyVolume();
    }, 5 * 60 * 1000);
  } else if (radioDuckTimer) {
    clearTimeout(radioDuckTimer);
    radioDuckTimer = 0;
  }
}

function radioSetVolume(v, save) {
  radioVolume = Math.round(Math.max(0, Math.min(1, Number(v))) * 100) / 100;
  radioApplyVolume();
  if (save) window.bait.settingsSet({ radioVolume: radioVolume });
}

function radioPlayStation(st, save) {
  if (!st || !st.url) return;
  // переключили станцию - старую запись закрываем и сохраняем
  if (radioRecActive && (!radioCur || radioCur.id !== st.id)) radioToggleRec();
  // одновременно радио и музыка не играют: включаем то, что выбрали
  if (musicPlaying) musicStopNow();
  radioCur = st;
  radioPlaying = true;
  try {
    const mode = mediaSetSrc(radioAudio, st.url);
    eqResume(); // эквалайзер мог усыпить звуковой контекст
    if (mode === "direct") {
      const p = radioAudio.play();
      if (p && p.catch) p.catch(() => { radioPlaying = false; paintRadio(); });
    } else if (mode === "hls") {
      radioAudio.play().catch(() => {});
    } else {
      // нет hls.js или ошибка - честно показываем, что станция не играет
      radioPlaying = false;
      paintRadio();
    }
  } catch (e) {
    radioPlaying = false;
  }
  if (save !== false) window.bait.settingsSet({ radioStation: st.id });
  paintRadio();
  try {
    mediaActiveSync("radio");
  } catch (e) {}
}

function radioStopNow(save) {
  if (radioRecActive) radioToggleRec();
  try {
    mediaClearHls(radioAudio);
    radioAudio.pause();
    radioAudio.removeAttribute("src");
    radioAudio.load();
  } catch (e) {}
  radioPlaying = false;
  if (save) window.bait.settingsSet({ radioStation: radioCur ? radioCur.id : "" });
  paintRadio();
  try {
    mediaActiveSync();
  } catch (e) {}
}

function radioStep(dir) {
  const list = radioData.stations || [];
  if (!list.length) return;
  let i = list.findIndex((s) => radioCur && s.id === radioCur.id);
  if (i < 0) i = dir > 0 ? -1 : 0;
  const n = (i + dir + list.length) % list.length;
  radioPlayStation(list[n]);
}

function radioBuildGenres() {
  radioGenresEl.innerHTML = "";
  for (const g of radioData.genres || []) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = g;
    b.dataset.genre = g;
    b.classList.toggle("on", g === radioGenre);
    b.onclick = () => {
      radioGenre = g;
      radioBuildGenres();
      radioBuildList();
    };
    radioGenresEl.appendChild(b);
  }
}

function radioBuildList() {
  radioListEl.innerHTML = "";
  const all = (radioData.stations || []);
  const list = radioGenre === "все"
    ? all
    : all.filter((s) => (radioGenre === "зарубежные" ? s.foreign : s.genre === radioGenre));
  if (!list.length) {
    const d = document.createElement("div");
    d.style.cssText = "font-size:11.5px;color:var(--dim);padding:4px 2px";
    d.textContent = "в этом стиле пока нет станций";
    radioListEl.appendChild(d);
    return;
  }
  for (const s of list) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = s.id;
    b.textContent = s.name;
    b.classList.toggle("on", !!radioCur && radioCur.id === s.id);
    b.onclick = () => radioPlayStation(s);
    radioListEl.appendChild(b);
  }
}

async function radioInit() {
  if (radioLoaded) return;
  let data = null;
  let s = null;
  try {
    data = await window.bait.radioStations();
    s = await window.bait.settingsGet();
  } catch (e) {}
  radioData = data || { stations: [], genres: [] };
  customStations = s && Array.isArray(s.customStations) ? s.customStations : [];
  radioSetVolume(s && Number.isFinite(Number(s.radioVolume)) ? Number(s.radioVolume) : 0.8, false);
  radioCustomMerge();
  const saved = radioStationById((s && s.radioStation) || "");
  if (saved) radioCur = saved;
  radioLoaded = true;
  radioBuildGenres();
  radioBuildList();
  radioBuildCustomList();
  paintRadio();
}

function radioOnEvent(ev) {
  if (!ev || !ev.action) return;
  radioAnswerPending = true;
  if (ev.action === "play" && ev.station) {
    if (Number.isFinite(Number(ev.volume))) radioSetVolume(Number(ev.volume), false);
    radioPlayStation(ev.station, false);
    return;
  }
  if (ev.action === "stop") {
    radioStopNow(false);
    return;
  }
  if (ev.action === "resume") {
    if (!radioPlaying && radioCur) radioPlayStation(radioCur);
    return;
  }
  if (ev.action === "volume" && Number.isFinite(Number(ev.volume))) {
    radioSetVolume(Number(ev.volume), false);
  }
}

radioBtnEl.onclick = async () => {
  if (radioPanel.classList.contains("on")) {
    radioPanel.classList.remove("on");
    return;
  }
  voicePanel.classList.remove("on");
  histPanel.classList.remove("on");
  musicPanel.classList.remove("on");
  radioPanel.classList.add("on");
  await radioInit();
};

radioPlayBtn.onclick = () => {
  if (radioPlaying) {
    radioAudio.pause();
    radioPlaying = false;
    paintRadio();
    return;
  }
  if (radioCur) radioPlayStation(radioCur);
  else if (radioData.stations.length) radioPlayStation(radioData.stations[0]);
};

radioStopBtn.onclick = () => radioStopNow(false);
radioPrevBtn.onclick = () => radioStep(-1);
radioNextBtn.onclick = () => radioStep(1);
radioRecBtn.onclick = () => radioToggleRec();
document.getElementById("radioAllBtn").onclick = () => {
  radioGenre = "все";
  radioStylesEl.style.display = "block";
  radioStyleChk.checked = true;
  radioBuildGenres();
  radioBuildList();
};

radioVolEl.oninput = () => radioSetVolume(Number(radioVolEl.value) / 100, false);
radioVolEl.onchange = () => window.bait.settingsSet({ radioVolume: radioVolume });
document.getElementById("radioVolDown").onclick = () => radioSetVolume(radioVolume - 0.1, true);
document.getElementById("radioVolUp").onclick = () => radioSetVolume(radioVolume + 0.1, true);

// колесико мыши на полосе громкости: вверх - громче, вниз - тише (как в Windows 11)
function bindVolumeWheel(el, getter, setter) {
  if (!el) return;
  el.title = "громкость: крути колесико мыши (вверх - громче, вниз - тише)";
  el.addEventListener("wheel", (e) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    setter(getter() + dir * 0.05);
  }, { passive: false });
}
bindVolumeWheel(radioVolEl, () => radioVolume, (v) => radioSetVolume(v, true));

radioStyleChk.onchange = () => {
  radioStylesEl.style.display = radioStyleChk.checked ? "block" : "none";
  if (radioStyleChk.checked) {
    if (!radioLoaded) radioInit().then(() => { radioBuildGenres(); radioBuildList(); });
    else { radioBuildGenres(); radioBuildList(); }
  }
};

document.addEventListener("mousedown", (e) => {
  if (!radioPanel.classList.contains("on")) return;
  if (radioPanel.contains(e.target) || radioBtnEl.contains(e.target)) return;
  radioPanel.classList.remove("on");
});

radioInit();

// для проверки вживую (CDP): состояние плеера
window.baitRadioState = () => ({
  cur: radioCur ? radioCur.id : "",
  playing: radioPlaying,
  src: radioAudio.src,
  vol: radioVolume,
  error: radioAudio.error ? radioAudio.error.code : 0,
  paused: radioAudio.paused,
  stations: (radioData.stations || []).length,
});

// ---------- музыка: свободные треки и своя папка ----------
const musicBtnEl = document.getElementById("musicBtn");
const musicPanel = document.getElementById("musicPanel");
const musicTabFreeEl = document.getElementById("musicTabFree");
const musicTabLocalEl = document.getElementById("musicTabLocal");
const musicNowEl = document.getElementById("musicNow");
const musicSubEl = document.getElementById("musicSub");
const musicPlayBtn = document.getElementById("musicPlay");
const musicStopBtn = document.getElementById("musicStop");
const musicPrevBtn = document.getElementById("musicPrev");
const musicNextBtn = document.getElementById("musicNext");
const musicRecBtn = document.getElementById("musicRec");
const musicVolEl = document.getElementById("musicVol");
const musicVolValEl = document.getElementById("musicVolVal");
const musicFreeBox = document.getElementById("musicFreeBox");
const musicLocalBox = document.getElementById("musicLocalBox");
const musicSearchEl = document.getElementById("musicSearch");
const musicFindBtn = document.getElementById("musicFindBtn");
const musicNoteEl = document.getElementById("musicNote");
const musicListEl = document.getElementById("musicList");
const musicLocalSearchEl = document.getElementById("musicLocalSearch");
const musicLocalFind = document.getElementById("musicLocalFind");
const musicLocalListEl = document.getElementById("musicLocalList");
const musicDirBtn = document.getElementById("musicDirBtn");
const musicRescan = document.getElementById("musicRescan");
const musicDirInfoEl = document.getElementById("musicDirInfo");
const musicSeekEl = document.getElementById("musicSeek");
const musicTimeEl = document.getElementById("musicTime");
const musicLeftEl = document.getElementById("musicLeft");
const plSelect = document.getElementById("plSelect");
const plNewBtn = document.getElementById("plNew");
const plRenBtn = document.getElementById("plRen");
const plDelBtn = document.getElementById("plDel");
const plAddBtn = document.getElementById("plAdd");
const plDropBtn = document.getElementById("plDrop");
const plShuffleBtn = document.getElementById("plShuffle");
const plRepeatBtn = document.getElementById("plRepeat");
const plInfoEl = document.getElementById("plInfo");
const miniPlayerEl = document.getElementById("miniPlayer");
const miniNowEl = document.getElementById("miniNow");
const miniSubEl = document.getElementById("miniSub");
const miniSeekEl = document.getElementById("miniSeek");
const miniTimeEl = document.getElementById("miniTime");
const miniLeftEl = document.getElementById("miniLeft");
const miniPlayEl = document.getElementById("miniPlay");
const miniRecEl = document.getElementById("miniRec");
const miniVolEl = document.getElementById("miniVol");
const miniVolValEl = document.getElementById("miniVolVal");

const musicAudio = new Audio();
musicAudio.preload = "none";
let musicVolume = 0.8;
let musicSource = "free";
let musicCur = null;
let musicLastTrack = null; // последний игравший трек (settings.musicLast) - выделяем в списке после перезапуска
let musicQueue = [];
let musicIdx = -1;
let musicPlaying = false;
let musicLoaded = false;
let musicShown = false;

const musicToast = typeof radioRecToast === "function" ? radioRecToast : (m, ms) => {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = m;
  el.classList.add("on");
  setTimeout(() => el.classList.remove("on"), ms || 1600);
};

// сообщаем главному процессу, что звучит: от этого зависит, кому адресованы
// команды «стоп», «дальше», «тише» - радио или музыке
let lastMedia = "";
function mediaActiveSync(forceKind) {
  if (forceKind === "music" || forceKind === "radio") lastMedia = forceKind;
  let kind = "none";
  if (musicPlaying && radioPlaying) kind = lastMedia || "music";
  else if (musicPlaying) kind = "music";
  else if (radioPlaying) kind = "radio";
  try {
    window.bait.mediaActive(kind);
  } catch (e) {}
}

function musicApplyVolume() {
  musicAudio.volume = radioIsDucked() ? Math.min(musicVolume, RADIO_DUCK_VOLUME) : musicVolume;
  const pct = Math.round(musicVolume * 100);
  musicVolEl.value = String(pct);
  musicVolValEl.textContent = String(pct);
  if (miniVolEl) miniVolEl.value = String(pct);
  if (miniVolValEl) miniVolValEl.textContent = String(pct);
}

function musicSetVolume(v, save) {
  musicVolume = Math.round(Math.max(0, Math.min(1, Number(v))) * 100) / 100;
  musicApplyVolume();
  if (save) window.bait.settingsSet({ musicVolume: musicVolume });
}

function musicPaintDir(d) {
  if (!d || !d.dir) {
    musicDirInfoEl.textContent = "папка не выбрана";
    return;
  }
  const when = d.at ? " · обновлено " + new Date(d.at).toLocaleString("ru-RU") : "";
  musicDirInfoEl.textContent = d.dir + " · " + (d.count || 0) + " треков" + when;
}

function musicArtistOf(t) {
  if (!t) return "";
  if (t.source === "local") return t.artist || "моя папка";
  if (t.source === "archive") return t.artist || "открытый архив";
  return t.artist || "Audius";
}

// качество трека для подписи сверху: «128 кб/с», «256 кб/с», «320 кб/с»
function musicQualityOf(t) {
  if (!t) return "";
  const br = Math.round(Number(t.bitrate) || 0);
  return br > 0 ? br + " кб/с" : "";
}

// «Исполнитель - Название» для списка треков
function musicTrackLabel(t) {
  const artist = String((t && t.artist) || "").trim();
  const title = String((t && t.title) || "").trim() || "(без названия)";
  return artist ? artist + " - " + title : title;
}

// «3:45» - длительность трека для списка
function musicDurText(t) {
  const d = Number(t && t.duration) || 0;
  return d > 0 ? musicFmt(d) : "";
}

// подпись под названием: «Исполнитель · 256 кб/с · играет»
function musicLineSub(t, playing, extra) {
  const parts = [];
  parts.push(t && t.artist ? t.artist : musicArtistOf(t));
  const q = musicQualityOf(t);
  if (q) parts.push(q);
  parts.push(extra || (playing ? "играет" : "пауза"));
  return parts.join(" · ");
}

function musicPaintLists() {
  for (const el of [musicListEl, musicLocalListEl]) {
    for (const b of el.querySelectorAll("button")) {
      b.classList.toggle("on", !!musicCur && b.dataset.id === musicCur.id);
      const isLast = !musicCur && !!musicLastTrack && b.dataset.id === musicLastTrack.id;
      b.classList.toggle("last", isLast);
      if (isLast) b.title = "звучала последней";
    }
  }
}

function musicTogglePlay() {
  if (musicPlaying) {
    musicAudio.pause();
    musicPlaying = false;
    musicPaint();
    return;
  }
  if (musicCur) musicPlayTrack(musicCur);
  else if (musicQueue.length) {
    musicIdx = 0;
    musicPlayTrack(musicQueue[0]);
  } else {
    (musicSource === "local" ? musicLocalSearchEl : musicSearchEl).focus();
  }
}

function musicPaint() {
  try { aimpPaint(); } catch (e) {}
  const lastOnly = !musicCur && musicLastTrack ? musicLastTrack : null;
  const shown = musicCur || lastOnly;
  musicNowEl.textContent = shown ? shown.title || "трек" : "трек не выбран";
  musicSubEl.textContent = shown
    ? musicLineSub(shown, musicPlaying, lastOnly ? "последняя" : "")
    : "выбери трек или свою папку";
  musicPlayBtn.textContent = musicPlaying ? "⏸" : "▶";
  musicPlayBtn.classList.toggle("on", musicPlaying);
  musicBtnEl.classList.toggle("on", musicPlaying);
  musicPaintLists();
  try {
    plPaint();
  } catch (e) {}
  if (miniPlayerEl) {
    miniPlayerEl.classList.toggle("on", musicShown);
    if (miniNowEl) {
      miniNowEl.textContent = shown ? shown.title || "трек" : "";
    }
    if (miniSubEl) {
      miniSubEl.textContent = shown ? musicLineSub(shown, musicPlaying, lastOnly ? "последняя" : "") : "";
    }
    if (miniPlayEl) {
      miniPlayEl.textContent = musicPlaying ? "⏸" : "▶";
      miniPlayEl.classList.toggle("on", musicPlaying);
    }
  }
  if (musicPlaying) mediaActiveSync("music");
}

// ---------- шкала проигрывания (как в winamp: 1:23 / 3:45, осталось 2:22) ----------
let musicSeeking = false;

function musicFmt(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (x) => String(x).padStart(2, "0");
  return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
}

function musicPaintTime() {
  if (!musicTimeEl) return;
  const dur = Number.isFinite(musicAudio.duration) && musicAudio.duration > 0 ? musicAudio.duration : 0;
  const cur = Math.max(0, Number(musicAudio.currentTime) || 0);
  const pct = dur ? String(Math.round((Math.min(cur, dur) / dur) * 1000)) : "0";
  const timeText = musicFmt(cur) + " / " + musicFmt(dur);
  const leftText = dur && cur < dur ? "осталось " + musicFmt(dur - cur) : "";
  try { aimpWavePaint(); } catch (e) {}
  if (!musicSeeking) {
    if (musicSeekEl) musicSeekEl.value = pct;
    if (miniSeekEl) miniSeekEl.value = pct;
  }
  musicTimeEl.textContent = timeText;
  if (musicLeftEl) musicLeftEl.textContent = leftText;
  if (miniTimeEl) miniTimeEl.textContent = timeText;
  if (miniLeftEl) miniLeftEl.textContent = leftText;
  if (musicSeekEl) musicSeekEl.disabled = !dur;
  if (miniSeekEl) miniSeekEl.disabled = !dur;
}

function musicResetTime() {
  musicSeeking = false;
  if (musicSeekEl) musicSeekEl.value = "0";
  if (miniSeekEl) miniSeekEl.value = "0";
  if (musicTimeEl) musicTimeEl.textContent = "0:00 / 0:00";
  if (miniTimeEl) miniTimeEl.textContent = "0:00 / 0:00";
  if (musicLeftEl) musicLeftEl.textContent = "";
  if (miniLeftEl) miniLeftEl.textContent = "";
}

musicAudio.addEventListener("timeupdate", musicPaintTime);
musicAudio.addEventListener("loadedmetadata", musicPaintTime);
musicAudio.addEventListener("durationchange", musicPaintTime);
musicAudio.addEventListener("emptied", musicResetTime);

// оба ползунка (в панели и над чатом) перематывают одинаково
function musicBindSeek(el) {
  if (!el) return;
  const seekTo = () => {
    const dur = Number(musicAudio.duration);
    if (!Number.isFinite(dur) || dur <= 0) return;
    musicAudio.currentTime = (Number(el.value) / 1000) * dur;
    musicPaintTime();
  };
  el.addEventListener("pointerdown", () => { musicSeeking = true; });
  el.addEventListener("input", seekTo);
  el.addEventListener("change", () => { musicSeeking = false; seekTo(); });
  el.addEventListener("pointerup", () => { musicSeeking = false; seekTo(); });
}
musicBindSeek(musicSeekEl);
musicBindSeek(miniSeekEl);

function musicTabPaint() {
  const local = musicSource === "local";
  musicTabFreeEl.classList.toggle("on", !local);
  musicTabLocalEl.classList.toggle("on", local);
  musicFreeBox.style.display = local ? "none" : "block";
  musicLocalBox.style.display = local ? "block" : "none";
}

function musicSetSource(src) {
  musicSource = src === "local" ? "local" : "free";
  musicTabPaint();
  window.bait.settingsSet({ musicSource: musicSource });
  // переключились на свою папку - подтягиваем песни, если список ещё пуст
  if (musicSource === "local" && !localAll.length) musicFindLocal(true);
}

function musicRenderList(el, tracks) {
  el.innerHTML = "";
  if (!tracks || !tracks.length) {
    const d = document.createElement("div");
    d.style.cssText = "font-size:11.5px;color:var(--dim);padding:4px 2px";
    d.textContent = "ничего не нашлось";
    el.appendChild(d);
    return;
  }
  tracks.forEach((t, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = t.id;
    const name = document.createElement("span");
    name.className = "tr-name";
    name.textContent = musicTrackLabel(t);
    b.appendChild(name);
    const dur = musicDurText(t);
    if (dur) {
      const d = document.createElement("span");
      d.className = "tr-dur";
      d.textContent = dur;
      b.appendChild(d);
    }
    b.classList.toggle("on", !!musicCur && musicCur.id === t.id);
    const isLast = !musicCur && !!musicLastTrack && musicLastTrack.id === t.id;
    b.classList.toggle("last", isLast);
    if (isLast) b.title = "звучала последней";
    b.onclick = () => {
      musicQueue = tracks.slice();
      musicIdx = i;
      musicPlayTrack(t);
    };
    el.appendChild(b);
  });
}

function musicPlayTrack(t) {
  if (!t || !t.url) return;
  // одновременно радио и музыка не играют: включаем то, что выбрали
  if (radioPlaying) radioStopNow(false);
  musicCur = t;
  musicPlaying = true;
  musicShown = true;
  // запоминаем последний трек: после перезапуска он выделится в списке
  musicLastTrack = {
    id: String(t.id || ""),
    source: t.source === "local" || t.source === "archive" || t.source === "audius" ? t.source : musicSource,
    title: String(t.title || ""),
    artist: String(t.artist || ""),
    album: String(t.album || ""),
    duration: Number(t.duration) || 0,
    bitrate: Number(t.bitrate) || 0,
    url: String(t.url || ""),
    path: String(t.path || ""),
  };
  try {
    window.bait.settingsSet({ musicLast: musicLastTrack });
  } catch (e) {}
  musicResetTime();
  try {
    musicAudio.src = t.url;
    musicAudio.load();
    eqResume();
    const p = musicAudio.play();
    if (p && p.catch) p.catch(() => { musicPlaying = false; musicPaint(); });
  } catch (e) {
    musicPlaying = false;
  }
  musicPaint();
}

function musicStopNow() {
  try {
    musicAudio.pause();
    musicAudio.removeAttribute("src");
    musicAudio.load();
  } catch (e) {}
  musicPlaying = false;
  musicShown = false;
  musicResetTime();
  musicPaint();
  mediaActiveSync();
}

function musicStep(dir) {
  if (!musicQueue.length) return;
  if (musicIdx < 0) musicIdx = 0;
  let n;
  if (musicShuffle && dir > 0 && musicQueue.length > 1) {
    n = musicIdx;
    while (n === musicIdx && musicQueue.length > 1) n = Math.floor(Math.random() * musicQueue.length);
  } else {
    n = (musicIdx + dir + musicQueue.length) % musicQueue.length;
  }
  musicIdx = n;
  musicPlayTrack(musicQueue[n]);
}

async function musicFindFree() {
  const q = musicSearchEl.value.trim();
  if (!q) return;
  musicNoteEl.textContent = "ищу…";
  musicListEl.innerHTML = "";
  let r = null;
  try {
    r = await window.bait.musicSearch("free", q);
  } catch (e) {
    r = { ok: false, error: String(e.message || e) };
  }
  if (!r || !r.ok) {
    musicNoteEl.textContent = "Не удалось найти: " + ((r && r.error) || "нет связи");
    return;
  }
  musicQueue = r.tracks || [];
  musicIdx = -1;
  musicRenderList(musicListEl, musicQueue);
  if (!musicQueue.length) {
    musicNoteEl.textContent = "Ничего не нашлось. Попробуй назвать исполнителя или проверь название.";
    return;
  }
  musicNoteEl.textContent = r.fallback
    ? "Audius недоступен из твоей сети - показан открытый архив."
    : r.source === "archive"
      ? "Источник: открытый архив."
      : "Источник: Audius.";
}

async function musicFindLocal(silent) {
  const q = musicLocalSearchEl.value.trim();
  let st = null;
  try {
    st = await window.bait.musicState();
  } catch (e) {}
  if (st && st.dir && !st.dir.dir) {
    musicPaintDir(st.dir);
    if (!silent) musicToast("Сначала выбери папку с музыкой", 2600);
    return;
  }
  musicLocalListEl.innerHTML = "";
  musicDirInfoEl.textContent = "читаю папку…";
  let r = null;
  try {
    r = await window.bait.musicSearch("local", q);
  } catch (e) {
    r = { ok: false, error: String(e.message || e) };
  }
  try {
    st = await window.bait.musicState();
  } catch (e) {}
  if (st) musicPaintDir(st.dir);
  if (!r || !r.ok) {
    musicToast("Папка не прочиталась: " + ((r && r.error) || "ошибка"), 2600);
    return;
  }
  const found = r.tracks || [];
  if (!q) {
    localAll = found.slice();
    plReload();
  } else {
    musicRenderLocal(found);
  }
  musicQueue = (q ? found : plTrackList()).slice();
  musicIdx = -1;
  if (!found.length) musicToast(q ? "В папке ничего похожего" : "В папке нет музыкальных файлов", 2600);
}

// ---------- плеер своей папки: список песен и плейлисты ----------
let localAll = [];
let playlists = [];
let plActive = "";
let musicShuffle = false;
let musicRepeat = 0;

function plIdNew() {
  return "pl" + Date.now().toString(36) + Math.floor(Math.random() * 100);
}

function plActiveObj() {
  return playlists.find((p) => p.id === plActive) || null;
}

function plTrackList() {
  const cur = plActiveObj();
  if (!cur) return localAll.slice();
  const byPath = new Map(localAll.map((t) => [t.path, t]));
  return cur.tracks.map((p) => byPath.get(p)).filter(Boolean);
}

function plSaveSoon() {
  try {
    window.bait.settingsSet({ playlists: playlists, playlistActive: plActive });
  } catch (e) {}
}

function plPaint() {
  if (!plSelect) return;
  plSelect.innerHTML = "";
  const all = document.createElement("option");
  all.value = "";
  all.textContent = "все песни (" + localAll.length + ")";
  plSelect.appendChild(all);
  for (const p of playlists) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.name + " (" + p.tracks.length + ")";
    plSelect.appendChild(o);
  }
  plSelect.value = plActive;
  const cur = plActiveObj();
  plInfoEl.textContent = cur
    ? "плейлист «" + cur.name + "» · " + cur.tracks.length + " треков"
    : "все песни папки · " + localAll.length + " треков";
  const t = musicCur && musicCur.source === "local" ? musicCur : null;
  const has = !!(cur && t && t.path && cur.tracks.includes(t.path));
  plAddBtn.disabled = !cur || !t || !t.path || has;
  plDropBtn.disabled = !cur || !has;
  plRenBtn.disabled = !cur;
  plDelBtn.disabled = !cur;
  plShuffleBtn.classList.toggle("on", musicShuffle);
  plRepeatBtn.classList.toggle("on", musicRepeat > 0);
}

function plReload() {
  plPaint();
  musicRenderLocal(plActiveObj() ? plTrackList() : localAll);
}

function musicRenderLocal(list) {
  musicLocalListEl.innerHTML = "";
  if (!list || !list.length) {
    const d = document.createElement("div");
    d.style.cssText = "font-size:11.5px;color:var(--dim);padding:4px 2px";
    d.textContent = plActiveObj() ? "в этом плейлисте пока пусто" : "ничего не нашлось";
    musicLocalListEl.appendChild(d);
    return;
  }
  list.forEach((t, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = t.id;
    const num = document.createElement("span");
    num.className = "tr-num";
    num.textContent = String(i + 1);
    const name = document.createElement("span");
    name.className = "tr-name";
    name.textContent = musicTrackLabel(t);
    b.append(num, name);
    const dur = musicDurText(t);
    if (dur) {
      const d = document.createElement("span");
      d.className = "tr-dur";
      d.textContent = dur;
      b.appendChild(d);
    }
    b.classList.toggle("on", !!musicCur && musicCur.id === t.id);
    const isLast = !musicCur && !!musicLastTrack && musicLastTrack.id === t.id;
    b.classList.toggle("last", isLast);
    if (isLast) b.title = "звучала последней";
    b.onclick = () => {
      musicQueue = list.slice();
      musicIdx = i;
      musicPlayTrack(t);
      plPaint();
    };
    musicLocalListEl.appendChild(b);
  });
}

async function musicToggleRec() {
  if (!musicCur) {
    musicToast("Сначала включи трек", 2200);
    return;
  }
  if (musicCur.source === "audius") {
    musicToast("Треки Audius сохранять нельзя - их правила", 2800);
    return;
  }
  musicRecBtn.disabled = true;
  try {
    const r = await window.bait.musicSave(musicCur);
    if (r && r.ok) musicToast("Сохранено на рабочий стол: " + r.name, 3200);
    else musicToast("Не удалось сохранить: " + ((r && r.error) || "ошибка"), 2800);
  } catch (e) {
    musicToast("Не удалось сохранить: " + String(e.message || e), 2800);
  } finally {
    musicRecBtn.disabled = false;
  }
}

// ---------- AIMP-панель в #musicPanel: волна, управление, скины ----------
function aimpHash(s) {
  let h = 5381;
  for (let i = 0; i < String(s || "").length; i++) h = ((h * 31 + String(s).charCodeAt(i)) | 0) >>> 0;
  return h >>> 0;
}

function aimpFmtSec(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const pad = (x) => String(x).padStart(2, "0");
  return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
}

// псевдо-волна из хеша имени трека: детерминированная, без декодирования аудио
function aimpWaveBars(name, n) {
  const h = aimpHash(name);
  const out = [];
  for (let i = 0; i < n; i++) {
    const hh = aimpHash(h + ":" + i + ":" + (name || ""));
    out.push(6 + (hh % 25)); // 6..30
  }
  return out;
}

// 4 встроенных скина: значения CSS-переменных плеера (тёмный в стиле чата + зелёный по умолчанию)
const AIMP_CLASS = { aimpGreen: "skin-aimpGreen", aimpBlue: "skin-aimpBlue", aimpPurple: "skin-aimpPurple", aimpOrange: "skin-aimpOrange", aimpRed: "skin-aimpRed", graphite: "skin-graphite", light: "skin-light" };
const AIMP_SKINS = {
  aimpGreen: { name: "AIMP зелёный", cls: "skin-aimpGreen" },
  aimpBlue: { name: "AIMP синий", cls: "skin-aimpBlue" },
  aimpPurple: { name: "AIMP фиолетовый", cls: "skin-aimpPurple" },
  aimpOrange: { name: "AIMP оранжевый", cls: "skin-aimpOrange" },
  aimpRed: { name: "AIMP красный", cls: "skin-aimpRed" },
  graphite: { name: "Ночной графит", cls: "skin-graphite" },
  light: { name: "Светлый", cls: "skin-light" },
};
let aimpSkin = "aimpGreen";

function aimpSkinApply(name, save) {
  const key = (name && AIMP_SKINS[name]) || (String(name || "").indexOf("user:") === 0 && AIMP_SKINS[name]) ? name : "aimpGreen";
  const s = AIMP_SKINS[key] || AIMP_SKINS.aimpGreen;
  const targetEl = document.getElementById("musicPanel");
  if (targetEl) {
    targetEl.classList.remove("music-player-skin");
    for (const c of Object.values(AIMP_CLASS)) targetEl.classList.remove(c);
    if (s.cls) { targetEl.classList.add("music-player-skin"); targetEl.classList.add(s.cls); }
  }
  const st = document.getElementById("musicSkinStyle");
  if (!st) { const n = document.createElement("style"); n.id = "musicSkinStyle"; document.head.appendChild(n); }
  const st2 = document.getElementById("musicSkinStyle");
  st2.textContent = s.cls ? "" : String(s.css || "");
  aimpSkin = key;
  if (save) try { window.bait.settingsSet({ musicSkin: key }); } catch (e) {}
  const sel = document.getElementById("aimpSkinSel");
  if (sel) sel.value = key;
}

function aimpSkinList() {
  const sel = document.getElementById("aimpSkinSel");
  if (!sel) return;
  sel.innerHTML = "";
  const keys = Object.keys(AIMP_SKINS);
  for (const k of keys) { const o = document.createElement("option"); o.value = k; o.textContent = AIMP_SKINS[k].name; sel.appendChild(o); }
  const custom = (window.bait && window.bait.settingsGet ? null : null);
  void custom;
}

// карточки трека: обложка-заглушка, формат, статус
function aimpIconSvg(code, big) {
  const c = Number(code) || 0;
  const s = big ? 'width="44" height="44" viewBox="0 0 44 44"' : 'width="18" height="18" viewBox="0 0 44 44"';
  if (c >= 95) return '<svg ' + s + ' aria-hidden="true"><path d="M13 34 L19 22 L22 14 L25 22 L31 34" fill="#f5cc4c" stroke="#e0a81f" stroke-width="1.6"/><g stroke="#f2d98a" stroke-width="1.5" stroke-linecap="round"><line x1="22" y1="9" x2="22" y2="13"/><line x1="13" y1="16" x2="17" y2="19"/><line x1="27" y1="16" x2="31" y2="20"/></g></svg>';
  if (c >= 85) return '<svg ' + s + ' aria-hidden="true"><rect x="7" y="15" rx="5" width="30" height="18" fill="#bfd2e4" stroke="#8fa5ba" stroke-width="1.4"/><circle cx="18" cy="22" r="8" fill="#cfe0ee"/><g stroke="#7fb6e8" stroke-width="1.8" stroke-linecap="round"><line x1="11" y1="36" x2="11" y2="40"/><line x1="20" y1="36" x2="20" y2="40"/><line x1="29" y1="36" x2="29" y2="40"/></g><circle cx="23" cy="34" r="2.2" fill="#fff" stroke="#b9d2e8" stroke-width="1"/></svg>';
  if (c >= 80) return '<svg ' + s + ' aria-hidden="true"><rect x="7" y="14" rx="5" width="30" height="19" fill="#bfd2e4" stroke="#8fa5ba" stroke-width="1.4"/><circle cx="18" cy="22" r="9" fill="#cfe0ee"/><g stroke="#7fb6e8" stroke-width="1.9" stroke-linecap="round"><line x1="12" y1="35" x2="12" y2="41"/><line x1="20" y1="36" x2="20" y2="41"/><line x1="28" y1="35" x2="28" y2="41"/></g></svg>';
  if (c >= 71) return '<svg ' + s + ' aria-hidden="true"><rect x="7" y="15" rx="5" width="30" height="18" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="18" cy="22" r="8" fill="#dbe6f1"/><g fill="#ffffff" stroke="#b9d2e8" stroke-width="1.2"><circle cx="13" cy="36" r="2.6"/><circle cx="21" cy="38" r="2.6"/><circle cx="29" cy="36" r="2.6"/></g></svg>';
  if (c >= 61) return '<svg ' + s + ' aria-hidden="true"><rect x="7" y="14" rx="5" width="30" height="19" fill="#bfd2e4" stroke="#8fa5ba" stroke-width="1.4"/><circle cx="18" cy="22" r="9" fill="#cfe0ee"/><g stroke="#7fb6e8" stroke-width="1.9" stroke-linecap="round"><line x1="12" y1="35" x2="12" y2="41"/><line x1="20" y1="36" x2="20" y2="41"/><line x1="28" y1="35" x2="28" y2="41"/></g></svg>';
  if (c >= 51) return '<svg ' + s + ' aria-hidden="true"><rect x="7" y="15" rx="5" width="30" height="18" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="17" cy="24" r="8" fill="#dbe6f1"/><circle cx="30" cy="22" r="7" fill="#dbe6f1"/><g stroke="#7fb6e8" stroke-width="1.7" stroke-linecap="round"><line x1="12" y1="36" x2="12" y2="40"/><line x1="19" y1="37" x2="19" y2="40"/><line x1="26" y1="36" x2="26" y2="40"/></g></svg>';
  if (c >= 45) return '<svg ' + s + ' aria-hidden="true"><rect x="5" y="14" rx="5" width="34" height="20" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="14" cy="25" r="7" fill="#dbe6f1"/><circle cx="30" cy="24" r="7" fill="#dbe6f1"/><line x1="6" y1="34" x2="38" y2="34" stroke="#8ea9bd" stroke-width="2" stroke-linecap="round"/></svg>';
  if (c === 3) return '<svg ' + s + ' aria-hidden="true"><rect x="7" y="16" rx="5" width="30" height="19" fill="#cfd9e6" stroke="#92a2b2" stroke-width="1.4"/><circle cx="16" cy="25" r="9" fill="#dbe6f1"/><circle cx="30" cy="22" r="8" fill="#dbe6f1"/></svg>';
  if (c === 2) return '<svg ' + s + ' aria-hidden="true"><circle cx="30" cy="16" r="8" fill="#f7c948" stroke="#e8a81a" stroke-width="1.3"/><g stroke="#f4d47a" stroke-width="1.4" stroke-linecap="round"><line x1="30" y1="10" x2="30" y2="14"/><line x1="33" y1="13" x2="35" y2="15"/></g><rect x="6" y="18" rx="5" width="30" height="18" fill="#d8e2ee" stroke="#9aa7b8" stroke-width="1.4"/><circle cx="16" cy="26" r="8" fill="#e4edf4"/></svg>';
  return '<svg ' + s + ' aria-hidden="true"><circle cx="22" cy="22" r="11" fill="#f7c948" stroke="#e8a81a" stroke-width="1.5"/><g stroke="#f4d47a" stroke-width="1.7" stroke-linecap="round"><line x1="22" y1="2" x2="22" y2="10"/><line x1="22" y1="34" x2="22" y2="42"/><line x1="2" y1="22" x2="10" y2="22"/><line x1="34" y1="22" x2="42" y2="22"/><line x1="9" y1="9" x2="14.6" y2="14.6"/><line x1="29.4" y1="9" x2="35.4" y2="14.6"/><line x1="9" y1="35" x2="14.6" y2="29.4"/><line x1="35.4" y1="35" x2="29.8" y2="29.4"/></g></svg>';
}

function aimpCover() {
  const el = document.getElementById("aimpCover");
  if (el) el.innerHTML = aimpIconSvg((musicCur && Number(musicCur.code)) || 0, true);
}

function aimpFmtLine(t) {
  const br = t && Number(t.bitrate) ? Math.round(Number(t.bitrate)) : 0;
  const sr = t && t.sampleRate ? Math.round(Number(t.sampleRate) / 1000) : 44;
  if (br > 0) return "MP3 " + sr + " кГц " + br + " кбит/с Stereo";
  return "MP3 44 кГц ~192 кбит/с Stereo";
}

function aimpPaint() {
  const t = musicCur || (musicLastTrack ? musicLastTrack : null);
  const cover = document.getElementById("aimpCover");
  if (cover) cover.innerHTML = aimpIconSvg((t && Number(t.code)) || 0, true);
  const title = document.getElementById("aimpTitle");
  if (title) title.textContent = t && t.title ? String(t.title) : "трек не выбран";
  const artist = document.getElementById("aimpArtist");
  if (artist) artist.textContent = t && t.artist ? String(t.artist) : t && t.source === "local" ? "моя папка" : "";
  const fmt = document.getElementById("aimpFmt");
  if (fmt) fmt.textContent = t ? aimpFmtLine(t) : "MP3 44 кГц ~192 кбит/с Stereo";
  const st = document.getElementById("aimpStatus");
  if (st) st.textContent = musicPlaying ? "играет" : musicCur ? "пауза" : "стоп";
  const sh = document.getElementById("aimpShuffle");
  if (sh) sh.classList.toggle("on", !!musicShuffle);
  const rp = document.getElementById("aimpRepeat");
  if (rp) { rp.textContent = musicRepeat === 1 ? "повтор: все" : musicRepeat === 2 ? "повтор: один" : "повтор: выкл"; rp.classList.toggle("on", musicRepeat > 0); }
  const play = document.getElementById("aimpPlay");
  if (play) { play.textContent = musicPlaying ? "⏸" : "▶"; play.classList.toggle("on", !!musicPlaying); }
  try { aimpAutoScroll(); } catch (e) {}
}

function aimpAutoScroll() {
  const list = document.getElementById("musicLocalList");
  if (!list) return;
  const on = list.querySelector("button.on");
  if (on) on.scrollIntoView({ block: "center", behavior: "smooth" });
}

function aimpWavePaint() {
  const el = document.getElementById("aimpWave");
  if (!el) return;
  const dur = Number.isFinite(musicAudio.duration) && musicAudio.duration > 0 ? musicAudio.duration : 0;
  const cur = Math.max(0, Number(musicAudio.currentTime) || 0);
  const pct = dur ? Math.min(100, Math.round((cur / dur) * 100)) : 0;
  const name = (musicCur && (musicCur.title || musicCur.file || "")) || "трек";
  const bars = aimpWaveBars(name, 36);
  let svg = '<svg width="100%" height="34" viewBox="0 0 360 34" preserveAspectRatio="none" aria-hidden="true">';
  const waveEl = document.getElementById("aimpWave") || document.getElementById("musicPanel");
  const cs = waveEl ? getComputedStyle(waveEl) : getComputedStyle(document.body);
  const accent = cs.getPropertyValue("--pl-accent").trim() || "#2ecc40";
  const dim = cs.getPropertyValue("--pl-wave-dim").trim() || "#1c2936";
  for (let i = 0; i < bars.length; i++) {
    const h = bars[i];
    const x = Math.round((i / bars.length) * 332) + 14;
    const y = 34 - h;
    const fill = i / bars.length * 100 <= pct ? accent : dim;
    svg += '<rect x="' + x + '" y="' + y + '" width="3" height="' + h + '" rx="1" fill="' + fill + '"/>';
  }
  svg += "</svg>";
  el.innerHTML = svg;
  const tl = document.getElementById("aimpTimeL");
  if (tl) tl.textContent = aimpFmtSec(cur);
  const tr = document.getElementById("aimpTimeR");
  if (tr) tr.textContent = dur && cur < dur ? "осталось " + aimpFmtSec(dur - cur) : "0:00";
}

function aimpToggleShuffle() {
  musicShuffle = !musicShuffle;
  try { window.bait.settingsSet({ musicShuffle: musicShuffle }); } catch (e) {}
  aimpPaint();
}

function aimpRepeatNext(mode) {
  const m = Number(mode) >= 0 && Number(mode) <= 2 ? Number(mode) : 0;
  const next = m >= 2 ? 0 : (m + 1);
  return { mode: next, label: next === 1 ? "повтор: все" : next === 2 ? "повтор: один" : "повтор: выкл" };
}

function aimpCycleRepeat() {
  const r = aimpRepeatNext(musicRepeat);
  musicRepeat = r.mode;
  try { window.bait.settingsSet({ musicRepeat: musicRepeat }); } catch (e) {}
  aimpPaint();
  plPaint();
}

function aimpSeekPct(pct) {
  const dur = Number(musicAudio.duration);
  if (!Number.isFinite(dur) || dur <= 0) return;
  musicAudio.currentTime = (Math.max(0, Math.min(100, Number(pct))) / 100) * dur;
}

function aimpSkinLoadUser() {
  if (!window.bait || !window.bait.musicSkinPick) return;
  window.bait.musicSkinPick().then((r) => {
    if (!r || !r.ok) { if (r && r.error) aimpToastMsg(r.error, 2800); return; }
    const css = String(r.css || "");
    if (!/--pl-/.test(css)) { aimpToastMsg("в файле нет переменных --pl-*", 2800); return; }
    css = String(css).replace(/\.music-player-skin/g, "#musicPanel");
    let users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && x.name && x.css && /--pl-/.test(x.css));
    const name = String(r.name || "скин").replace(/\.css$/i, "");
    localStorage.setItem(HIST_KEY, JSON.stringify(sentHistory.slice(-200)));
    AIMP_SKINS["user:" + name] = { name: name, css: css };
  const mpEl = document.getElementById("musicPanel");
  if (mpEl) mpEl.classList.add("music-player-skin");
    aimpSkinList();
    aimpSkinApply("user:" + name);
    aimpToastMsg("скин применён: " + name, 2400);
  }).catch(() => {});
}

function aimpSkinDelete() {
  const sel = document.getElementById("aimpSkinSel");
  if (!sel) return;
  const key = sel.value;
  if (!key || key.indexOf("user:") !== 0) { aimpToastMsg("встроенный скин не удаляется", 2200); return; }
  delete AIMP_SKINS[key];
    let users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && x.name && x.css && /--pl-/.test(x.css));
/* removed mangled localStorage line */
  sel.remove(sel.selectedIndex);
  aimpSkinApply("aimpGreen");
  aimpToastMsg("скин удалён", 2000);
}

function aimpToastMsg(m, ms) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = m;
  el.classList.add("on");
  setTimeout(() => el.classList.remove("on"), ms || 2000);
}

function aimpInit() {
  aimpSkinList();
  try {
const raw = [];
    const u = JSON.parse(raw);
    if (Array.isArray(u)) for (const x of u) if (x && x.name && x.css && /--pl-/.test(x.css)) AIMP_SKINS["user:" + String(x.name)] = { name: String(x.name), css: String(x.css) };
  } catch (e) {}
  const skinFinish = (sk) => {
    aimpSkinList();
    aimpSkinApply(sk || "aimpGreen", false);
    const ssel = document.getElementById("aimpSkinSel");
    if (ssel && AIMP_SKINS[aimpSkin]) ssel.value = aimpSkin;
  };
  try {
    window.bait.settingsGet().then((s) => {
      if (s && s.musicSkin && (AIMP_SKINS[s.musicSkin] || String(s.musicSkin).indexOf("user:") === 0)) skinFinish(s.musicSkin);
      else skinFinish("aimpGreen");
    }).catch(() => skinFinish("aimpGreen"));
  } catch (e) { skinFinish("aimpGreen"); }
  const sel = document.getElementById("aimpSkinSel");
  if (sel) sel.onchange = () => aimpSkinApply(sel.value);
  const pick = document.getElementById("aimpSkinPick");
  if (pick) pick.onclick = aimpSkinLoadUser;
  const del = document.getElementById("aimpSkinDel");
  if (del) del.onclick = aimpSkinDelete;
  const v = document.getElementById("aimpVol");
  if (v) { v.value = String(Math.round(musicVolume * 100)); v.oninput = () => musicSetVolume(Number(v.value) / 100, true); v.onchange = () => musicSetVolume(Number(v.value) / 100, true); }
  const vv = document.getElementById("aimpVolVal");
  if (vv) vv.textContent = String(Math.round(musicVolume * 100));
  const sh = document.getElementById("aimpShuffle");
  if (sh) sh.onclick = aimpToggleShuffle;
  const rp = document.getElementById("aimpRepeat");
  if (rp) rp.onclick = aimpCycleRepeat;
  const play = document.getElementById("aimpPlay");
  if (play) play.onclick = aimpTogglePlayFixed;
  const prev = document.getElementById("aimpPrev");
  if (prev) prev.onclick = () => musicStep(-1);
  const nxt = document.getElementById("aimpNext");
  if (nxt) nxt.onclick = () => musicStep(1);
  const stop = document.getElementById("aimpStop");
  if (stop) stop.onclick = musicStopNow;
  const wave = document.getElementById("aimpWave");
  if (wave) wave.onclick = (ev) => {
    const r = wave.getBoundingClientRect();
    const pct = ((ev.clientX - r.left) / Math.max(1, r.width)) * 100;
    aimpSeekPct(pct);
  };
  if (window.bait && window.bait.onChat) {
    window.bait.onChat((ev) => {
      if (!ev || ev.type !== "music") return;
      try { aimpWavePaint(); } catch (e) {}
      try { aimpPaint(); } catch (e) {}
    });
  }
  aimpPaint();
}

async function musicLoadState() {
  try {
    const s = await window.bait.settingsGet();
    if (s) {
      musicSource = s.musicSource === "local" ? "local" : "free";
      const v = Number(s.musicVolume);
      musicSetVolume(Number.isFinite(v) ? v : 0.8, false);
  const shv = s && s.musicShuffle;
  if (typeof shv === "boolean") musicShuffle = shv;
  const rpv = s && s.musicRepeat;
  if (Number.isFinite(Number(rpv))) musicRepeat = Math.max(0, Math.min(2, Number(rpv)));
      playlists = Array.isArray(s.playlists)
        ? s.playlists
            .filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.tracks))
            .map((p) => ({ id: p.id, name: p.name.slice(0, 40), tracks: p.tracks.filter((x) => typeof x === "string") }))
            .slice(0, 100)
        : [];
      plActive = typeof s.playlistActive === "string" ? s.playlistActive : "";
      if (!plActiveObj()) plActive = "";
      if (s.musicLast && typeof s.musicLast === "object" && s.musicLast.id) {
        musicLastTrack = {
          id: String(s.musicLast.id),
          source: s.musicLast.source || "free",
          title: String(s.musicLast.title || ""),
          artist: String(s.musicLast.artist || ""),
          album: String(s.musicLast.album || ""),
          duration: Number(s.musicLast.duration) || 0,
          bitrate: Number(s.musicLast.bitrate) || 0,
          url: String(s.musicLast.url || ""),
          path: String(s.musicLast.path || ""),
        };
      }
    }
  } catch (e) {}
  try {
    const st = await window.bait.musicState();
    if (st) musicPaintDir(st.dir);
  } catch (e) {}
  plPaint();
  musicTabPaint();
  musicPaint();
  musicLoaded = true;
}

function musicCloseOthers() {
  for (const id of ["voicePanel", "radioPanel", "foodPanel", "histPanel"]) {
    const p = document.getElementById(id);
    if (p) p.classList.remove("on");
  }
}

async function musicOpen() {
  musicCloseOthers();
  musicPanel.classList.add("on");
  if (!musicLoaded) await musicLoadState();
  // папка уже выбрана раньше - сразу показываем песни, а не пустой список
  if (musicSource === "local" && !localAll.length) musicFindLocal(true);
}

function musicOnEvent(ev) {
  if (!ev || !ev.action) return;
  if (ev.action === "focus") {
    musicOpen();
    return;
  }
  if (ev.action === "play" && ev.track) {
    const list = Array.isArray(ev.list) && ev.list.length ? ev.list : [ev.track];
    const i = Math.max(0, list.findIndex((t) => t.id === ev.track.id));
    if (ev.source === "local" || ev.track.source === "local") {
      if (musicSource !== "local") musicSetSource("local");
      musicRenderLocal(list);
    } else {
      if (musicSource !== "free") musicSetSource("free");
      musicRenderList(musicListEl, list);
    }
    musicQueue = list.slice();
    musicIdx = i;
    musicOpen();
    if (Number.isFinite(Number(ev.volume))) musicSetVolume(Number(ev.volume), false);
    musicPlayTrack(ev.track);
    return;
  }
  if (ev.action === "suggest") {
    const list = Array.isArray(ev.list) ? ev.list : [];
    musicOpen();
    const el = musicSource === "local" ? musicLocalListEl : musicListEl;
    musicQueue = list.slice();
    musicIdx = -1;
    musicRenderList(el, list);
    if (musicSource === "local") musicNoteEl && (musicNoteEl.textContent = "");
    return;
  }
  if (ev.action === "volume" && Number.isFinite(Number(ev.volume))) {
    musicSetVolume(Number(ev.volume), false);
    return;
  }
  if (ev.action === "stop") {
    musicStopNow();
    return;
  }
  if (ev.action === "resume") {
    if (!musicPlaying && musicCur) musicPlayTrack(musicCur);
    return;
  }
  if (ev.action === "next" || ev.action === "prev") {
    const before = musicCur;
    musicStep(ev.action === "next" ? 1 : -1);
    const t = musicCur;
    const changed = !!(t && (!before || t.id !== before.id));
    try {
      window.bait.musicNow(changed ? { title: t.title, artist: t.artist } : null);
    } catch (e) {}
    return;
  }
}

musicAudio.addEventListener("ended", () => {
  try { if (typeof aimpOnEnded === "function") { aimpOnEnded(); return; } } catch (e) {}
  if (musicRepeat === 2 && musicCur) {
    try {
      musicAudio.currentTime = 0;
      const p = musicAudio.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
    return;
  }
  if (musicRepeat === 1) musicStep(1);
  else { musicPlaying = false; try { aimpPaint(); } catch (e) {} musicPaint(); }
});
musicAudio.addEventListener("error", () => {
  if (!musicCur) return;
  musicToast("Не удалось включить: " + (musicCur.title || "трек"), 2600);
  musicPlaying = false;
  musicPaint();
});

// ---------- эквалайзер (как в winamp/aimp) ----------
// Звук радио и музыки пропускаем через Web Audio: 10 полос + готовые пресеты.
// Пока эквалайзер не включён, элементы играют напрямую - ничего не меняется.
const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQ_PRESETS = [
  ["Выключен", null],
  ["Свой", null],
  ["Flat (ровно)", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ["Full Bass", [6, 5.5, 4.5, 2.5, 0, -1.5, -3, -3.5, -3.5, -3]],
  ["Full Treble", [-3.5, -3.5, -3, -1.5, 0, 1.5, 3, 4.5, 5.5, 6]],
  ["Full Bass & Treble", [5.5, 5.5, 4, 2, 0, -1.5, -1, 1.5, 4, 5]],
  ["Rock", [5, 4, 3, 1.5, -0.5, -1, 0.5, 3, 4, 4.5]],
  ["Pop", [-1.5, 0, 2, 3.5, 3, 1, 0, -1, -1, -1]],
  ["Rap", [5.5, 4.5, 2, 0.5, -0.5, 0.5, 1.5, 2, 3, 3.5]],
  ["Hip-Hop", [5, 4, 1.5, 2.5, 0, -1, 1, 1.5, 2.5, 3]],
  ["Jazz", [3.5, 3, 1.5, 1, 0, -1, 0, 1, 2.5, 3]],
  ["Classical", [3.5, 3, 2, 1.5, 0, -1.5, 0, 1.5, 3, 3.5]],
  ["Dance", [5, 4, 1.5, 0, 0, -2, 1, 3, 4, 4]],
  ["Techno", [5, 4, 1, 0, -1.5, -1, 0, 3, 4.5, 5]],
  ["Reggae", [3.5, 2.5, 0, 0, -0.5, 1.5, 2.5, 3, 3, 2.5]],
  ["Vocal", [-2, -1, 0, 1.5, 3, 3.5, 3, 1.5, 0, -1]],
  ["Live", [-1.5, 0, 1.5, 2.5, 2.5, 1, 0, -1, -1, -1.5]],
  ["Party", [3.5, 3, 2, 0.5, 0, -1, 0.5, 2, 3, 3.5]],
  ["Soft", [2, 1, 0, -0.5, 0, 1, 2, 2.5, 2, 1.5]],
  ["Bass Boost", [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
  ["Treble Boost", [0, 0, 0, 0, 0, 0, 2, 4, 5.5, 6]],
];
let eqOn = false;
let eqPreset = "Выключен";
let eqBands = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
let eqCtx = null;
let eqSaveTimer = 0;
const eqSources = new Map(); // элемент <audio> -> { src, pre, nodes }

function eqEnsure(el) {
  if (!el) return null;
  if (eqSources.has(el)) return eqSources.get(el);
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!eqCtx) eqCtx = new Ctx();
    if (eqCtx.state === "suspended") eqCtx.resume().catch(() => {});
    const src = eqCtx.createMediaElementSource(el);
    const pre = eqCtx.createGain();
    pre.gain.value = 1;
    const nodes = EQ_BANDS.map((hz) => {
      const b = eqCtx.createBiquadFilter();
      b.type = "peaking";
      b.frequency.value = hz;
      b.Q.value = 1;
      b.gain.value = 0;
      return b;
    });
    src.connect(pre);
    let last = pre;
    for (const n of nodes) {
      last.connect(n);
      last = n;
    }
    last.connect(eqCtx.destination);
    const rec = { src, pre, nodes };
    eqSources.set(el, rec);
    return rec;
  } catch (e) {
    return null;
  }
}

function eqResume() {
  if (!eqCtx) return;
  if (eqCtx.state === "suspended") eqCtx.resume().catch(() => {});
}

function eqApply() {
  for (const rec of eqSources.values()) {
    rec.nodes.forEach((n, i) => {
      n.gain.value = eqOn ? eqBands[i] : 0;
    });
  }
}

function eqPaintAll() {
  for (const box of [eqRadioBoxEl, eqMusicBoxEl]) {
    const ui = box && box._eq;
    if (!ui) continue;
    ui.sel.value = eqPreset;
    ui.inputs.forEach((x, i) => {
      x.r.value = String(eqBands[i]);
      x.v.textContent = String(eqBands[i]);
      x.r.disabled = !eqOn;
    });
    ui.bands.classList.toggle("dim", !eqOn);
  }
}

function eqSaveSoon() {
  clearTimeout(eqSaveTimer);
  eqSaveTimer = setTimeout(() => {
    try {
      window.bait.settingsSet({ eqOn: eqOn, eqPreset: eqPreset, eqBands: eqBands.slice() });
    } catch (e) {}
  }, 400);
}

function eqEnable() {
  eqEnsure(radioAudio);
  eqEnsure(musicAudio);
  eqResume();
  eqApply();
}

function eqSetPreset(name) {
  if (name === "Свой") return;
  const p = EQ_PRESETS.find((x) => x[0] === name);
  if (!p) return;
  if (!p[1]) {
    eqOn = false;
    eqPreset = "Выключен";
  } else {
    eqOn = true;
    eqPreset = name;
    eqBands = p[1].slice();
    eqEnable();
  }
  eqApply();
  eqPaintAll();
  eqSaveSoon();
}

function eqSetBand(i, v) {
  const n = Math.max(-12, Math.min(12, Math.round(Number(v) || 0)));
  eqBands[i] = n;
  eqPreset = "Свой";
  if (!eqOn) {
    eqOn = true;
    eqEnable();
  }
  eqApply();
  eqPaintAll();
  eqSaveSoon();
}

function eqBuildBox(box) {
  if (!box) return null;
  box.innerHTML = "";
  const head = document.createElement("div");
  head.className = "eqHead";
  const title = document.createElement("span");
  title.className = "eqTitle";
  title.textContent = "выбор заготовки";
  const sel = document.createElement("select");
  sel.title = "готовые наборы, как в winamp";
  for (const [name] of EQ_PRESETS) {
    const o = document.createElement("option");
    o.value = name;
    o.textContent = name;
    sel.appendChild(o);
  }
  const bandsBtn = document.createElement("button");
  bandsBtn.type = "button";
  bandsBtn.textContent = "Эквалайзер";
  bandsBtn.title = "показать/скрыть полосы эквалайзера";
  head.append(title, sel, bandsBtn);

  const bands = document.createElement("div");
  bands.className = "eqBands";
  const inputs = [];
  EQ_BANDS.forEach((hz, i) => {
    const col = document.createElement("div");
    col.className = "eqBand";
    const r = document.createElement("input");
    r.type = "range";
    r.min = "-12";
    r.max = "12";
    r.step = "1";
    r.value = "0";
    r.title = hz + " Гц";
    const h = document.createElement("div");
    h.className = "eqHz";
    h.textContent = hz >= 1000 ? hz / 1000 + "k" : String(hz);
    const v = document.createElement("div");
    v.className = "eqVal";
    v.textContent = "0";
    col.append(r, h, v);
    bands.appendChild(col);
    inputs.push({ r, v });
    r.oninput = () => eqSetBand(i, r.value);
    r.onchange = () => eqSaveSoon();
  });

  const note = document.createElement("div");
  note.className = "eqNote";
  note.textContent = "Действует и на радио, и на музыку. «Выключен» - звук без обработки.";

  box.append(head, bands, note);
  sel.onchange = () => eqSetPreset(sel.value);
  bandsBtn.onclick = () => bands.classList.toggle("on");
  box._eq = { sel, bands, inputs, bandsBtn };
  return box._eq;
}

const eqRadioBoxEl = document.getElementById("radioEq");
const eqMusicBoxEl = document.getElementById("musicEq");
eqBuildBox(eqRadioBoxEl);
eqBuildBox(eqMusicBoxEl);

async function eqLoad() {
  try {
    const s = await window.bait.settingsGet();
    if (!s) return;
    if (Array.isArray(s.eqBands) && s.eqBands.length === EQ_BANDS.length) {
      eqBands = s.eqBands.map((x) => Math.max(-12, Math.min(12, Number(x) || 0)));
    }
    eqPreset = typeof s.eqPreset === "string" && EQ_PRESETS.some((p) => p[0] === s.eqPreset) ? s.eqPreset : "Выключен";
    eqOn = s.eqOn === true && eqPreset !== "Выключен";
    if (eqOn) eqEnable();
    eqApply();
    eqPaintAll();
  } catch (e) {}
}
eqLoad();

// ---------- будильник и напоминания ----------
let alarmCtx = null;
let alarmTimer = 0;
let alarmStopTimer = 0;

function alarmBeepOnce() {
  if (!alarmCtx) return;
  try {
    const o = alarmCtx.createOscillator();
    const g = alarmCtx.createGain();
    o.type = "sine";
    o.frequency.value = 880;
    const t0 = alarmCtx.currentTime;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.05);
    g.gain.setValueAtTime(0.25, t0 + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
    o.connect(g);
    g.connect(alarmCtx.destination);
    o.start(t0);
    o.stop(t0 + 0.6);
  } catch (e) {}
}

function alarmStartBeep() {
  alarmStopBeep();
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    alarmCtx = new Ctx();
    if (alarmCtx.state === "suspended") alarmCtx.resume().catch(() => {});
    alarmBeepOnce();
    alarmTimer = setInterval(alarmBeepOnce, 1500);
    // через минуту звонок смолкает сам
    alarmStopTimer = setTimeout(alarmStopBeep, 60000);
  } catch (e) {}
}

function alarmStopBeep() {
  if (alarmTimer) {
    clearInterval(alarmTimer);
    alarmTimer = 0;
  }
  if (alarmStopTimer) {
    clearTimeout(alarmStopTimer);
    alarmStopTimer = 0;
  }
  if (alarmCtx) {
    try {
      alarmCtx.close();
    } catch (e) {}
    alarmCtx = null;
  }
}

function alarmOnEvent(ev) {
  const el = addMsg("bot", ev.text || "Будильник");
  if (ev.kind === "alarm") {
    const box = document.createElement("div");
    box.className = "actions";
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Выключить";
    b.onclick = () => {
      alarmStopBeep();
      b.disabled = true;
      b.textContent = "выключено";
    };
    box.appendChild(b);
    el.appendChild(box);
    alarmStartBeep();
  }
  chatEl.scrollTop = chatEl.scrollHeight;
}

musicBtnEl.onclick = async () => {
  if (musicPanel.classList.contains("on")) {
    musicPanel.classList.remove("on");
    return;
  }
  await musicOpen();
};

musicTabFreeEl.onclick = () => musicSetSource("free");
musicTabLocalEl.onclick = () => musicSetSource("local");
musicPlayBtn.onclick = () => aimpTogglePlayFixed();
musicStopBtn.onclick = () => musicStopNow();
musicPrevBtn.onclick = () => musicStep(-1);
musicNextBtn.onclick = () => musicStep(1);
musicRecBtn.onclick = () => musicToggleRec();
musicFindBtn.onclick = () => musicFindFree();
musicLocalFind.onclick = () => musicFindLocal();
musicSearchEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") musicFindFree();
});
musicLocalSearchEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") musicFindLocal();
});
// стёрли поиск (крестик в поле или Backspace до конца) - возвращаем весь список папки
function musicLocalReset() {
  if (musicLocalSearchEl.value.trim()) return;
  if (localAll.length) {
    plReload();
    const list = plActiveObj() ? plTrackList() : localAll;
    musicQueue = list.slice();
    musicIdx = musicCur ? list.findIndex((t) => t.id === musicCur.id) : -1;
  } else {
    musicFindLocal();
  }
}
musicLocalSearchEl.addEventListener("search", musicLocalReset);
musicLocalSearchEl.addEventListener("input", musicLocalReset);
musicVolEl.oninput = () => musicSetVolume(Number(musicVolEl.value) / 100, false);
musicVolEl.onchange = () => window.bait.settingsSet({ musicVolume: musicVolume });
document.getElementById("musicVolDown").onclick = () => musicSetVolume(musicVolume - 0.1, true);
document.getElementById("musicVolUp").onclick = () => musicSetVolume(musicVolume + 0.1, true);

// те же кнопки в мини-плеере над чатом
document.getElementById("miniPrev").onclick = () => musicStep(-1);
document.getElementById("miniPlay").onclick = () => musicTogglePlay();
document.getElementById("miniStop").onclick = () => musicStopNow();
document.getElementById("miniNext").onclick = () => musicStep(1);
miniRecEl.onclick = () => musicToggleRec();
miniVolEl.oninput = () => musicSetVolume(Number(miniVolEl.value) / 100, false);
miniVolEl.onchange = () => window.bait.settingsSet({ musicVolume: musicVolume });
document.getElementById("miniVolDown").onclick = () => musicSetVolume(musicVolume - 0.1, true);
document.getElementById("miniVolUp").onclick = () => musicSetVolume(musicVolume + 0.1, true);
bindVolumeWheel(musicVolEl, () => musicVolume, (v) => musicSetVolume(v, true));
bindVolumeWheel(miniVolEl, () => musicVolume, (v) => musicSetVolume(v, true));

musicDirBtn.onclick = async () => {
  musicDirInfoEl.textContent = "выбираю папку…";
  let r = null;
  try {
    r = await window.bait.musicDirPick();
  } catch (e) {
    r = { ok: false, error: String(e.message || e) };
  }
  if (r && r.ok) {
    musicPaintDir({ dir: r.dir, count: r.count, at: Date.now() });
    const short = String(r.dir || "").split(/[\\/]/).filter(Boolean).pop() || r.dir;
    musicToast("Папка выбрана: " + short + " · " + (r.count || 0) + " треков", 3000);
    musicFindLocal();
  } else if (r && r.error) {
    musicToast("Не получилось: " + r.error, 2600);
  } else {
    musicPaintDir(r || {});
  }
};

musicRescan.onclick = async () => {
  musicDirInfoEl.textContent = "читаю папку…";
  let r = null;
  try {
    r = await window.bait.musicScan();
  } catch (e) {
    r = { ok: false, error: String(e.message || e) };
  }
  if (r && r.ok) {
    musicPaintDir({ dir: r.dir, count: r.count, at: Date.now() });
    musicToast("Найдено " + (r.count || 0) + " треков", 2400);
    musicFindLocal();
  } else {
    musicToast("Сначала выбери папку", 2400);
    musicPaintDir(null);
  }
};

// ---------- плейлисты ----------
if (plSelect) {
  plSelect.onchange = () => {
    plActive = plSelect.value;
    plReload();
    // очередь идёт за плейлистом: «дальше» - следующая песня из него
    const list = plActiveObj() ? plTrackList() : localAll;
    musicQueue = list.slice();
    musicIdx = musicCur ? list.findIndex((t) => t.id === musicCur.id) : -1;
    plSaveSoon();
  };

  plNewBtn.onclick = () => {
    const name = String(prompt("Название плейлиста:", "Мой плейлист") || "").trim();
    if (!name) return;
    const p = { id: plIdNew(), name: name.slice(0, 40), tracks: [] };
    playlists.push(p);
    plActive = p.id;
    plPaint();
    musicRenderLocal([]);
    plSaveSoon();
    musicToast("Плейлист «" + p.name + "» создан", 2200);
  };

  plRenBtn.onclick = () => {
    const cur = plActiveObj();
    if (!cur) return;
    const name = String(prompt("Новое название плейлиста:", cur.name) || "").trim();
    if (!name) return;
    cur.name = name.slice(0, 40);
    plPaint();
    plSaveSoon();
  };

  plDelBtn.onclick = () => {
    const cur = plActiveObj();
    if (!cur) return;
    if (!confirm("Удалить плейлист «" + cur.name + "»? Сами песни останутся на диске.")) return;
    playlists = playlists.filter((p) => p.id !== cur.id);
    plActive = "";
    plReload();
    plSaveSoon();
  };

  plAddBtn.onclick = () => {
    const cur = plActiveObj();
    const t = musicCur && musicCur.source === "local" ? musicCur : null;
    if (!cur || !t || !t.path || cur.tracks.includes(t.path)) return;
    cur.tracks.push(t.path);
    plReload();
    plSaveSoon();
    musicToast("Добавлено в «" + cur.name + "»", 2000);
  };

  plDropBtn.onclick = () => {
    const cur = plActiveObj();
    const t = musicCur && musicCur.source === "local" ? musicCur : null;
    if (!cur || !t || !t.path) return;
    cur.tracks = cur.tracks.filter((p) => p !== t.path);
    plReload();
    plSaveSoon();
    musicToast("Убрано из «" + cur.name + "»", 2000);
  };

  plShuffleBtn.onclick = () => {
    musicShuffle = !musicShuffle;
    try { window.bait.settingsSet({ musicShuffle: musicShuffle }); } catch (e) {}
    aimpPaint();
    plPaint();
  };

  plRepeatBtn.onclick = () => {
    const r = aimpRepeatNext(musicRepeat);
    musicRepeat = r.mode;
    try { window.bait.settingsSet({ musicRepeat: musicRepeat }); } catch (e) {}
    aimpPaint();
    plPaint();
  };
}

document.addEventListener("mousedown", (e) => {
  if (!musicPanel.classList.contains("on")) return;
  if (musicPanel.contains(e.target) || musicBtnEl.contains(e.target)) return;
  musicPanel.classList.remove("on");
});

window.baitMusicState = () => ({
  cur: musicCur ? musicCur.id : "",
  playing: musicPlaying,
  src: musicAudio.src,
  vol: musicVolume,
  source: musicSource,
  error: musicAudio.error ? musicAudio.error.code : 0,
  paused: musicAudio.paused,
  queue: musicQueue.length,
});

// ---------- кухни: выбор кухни и категории блюд ----------
const cuisineBtnEl = document.getElementById("cuisineBtn");
const foodPanel = document.getElementById("foodPanel");
const foodCuisinesEl = document.getElementById("foodCuisines");
const foodCatsWrap = document.getElementById("foodCatsWrap");
const foodCatsHead = document.getElementById("foodCatsHead");
const foodCatsEl = document.getElementById("foodCats");

const FOOD_CUISINES = [
  ["русской", "Русская"],
  ["азиатской", "Азиатская"],
  ["греческой", "Греческая"],
  ["узбекской", "Узбекская"],
  ["грузинской", "Грузинская"],
  ["армянской", "Армянская"],
  ["японской", "Японская"],
  ["европейской", "Европейская"],
  ["французской", "Французская"],
  ["малазийской", "Малазийская"],
  ["вьетнамской", "Вьетнамская"],
  ["корейской", "Корейская"],
  ["итальянской", "Итальянская"],
  ["мексиканской", "Мексиканская"],
  ["китайской", "Китайская"],
  ["турецкой", "Турецкая"],
  ["американской", "Американская"],
  ["индийской", "Индийская"],
  ["бразильской", "Бразильская"],
  ["ливанской", "Ливанская"],
  ["марокканской", "Марокканская"],
  ["перуанской", "Перуанская"],
  ["немецкой", "Немецкая"],
  ["аргентинской", "Аргентинская"],
  ["индонезийской", "Индонезийская"],
  ["израильской", "Израильская"],
  ["британской", "Британская"],
  ["эфиопской", "Эфиопская"],
];

const FOOD_CATS = [
  ["первых", "Первые блюда"],
  ["вторых", "Вторые блюда"],
  ["десертов", "Десерты"],
  ["напитков", "Напитки"],
  ["", "Все блюда"],
];

let foodCuisine = "";

function foodSend(catQ) {
  if (!foodCuisine) return;
  const text = catQ
    ? `топ 400 ${catQ} блюд ${foodCuisine} кухни`
    : `топ 400 блюд ${foodCuisine} кухни`;
  foodPanel.classList.remove("on");
  if (busy) return;
  window.bait.chat(text);
}

function foodPaintCats() {
  foodCatsEl.innerHTML = "";
  for (const [q, label] of FOOD_CATS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = () => foodSend(q);
    foodCatsEl.appendChild(b);
  }
}

for (const [gen, label] of FOOD_CUISINES) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.gen = gen;
  b.textContent = label;
  b.onclick = () => {
    foodCuisine = gen;
    for (const other of foodCuisinesEl.children) other.classList.toggle("on", other.dataset.gen === gen);
    foodCatsHead.textContent = label + " кухня - что показать?";
    foodCatsWrap.style.display = "block";
    foodPaintCats();
  };
  foodCuisinesEl.appendChild(b);
}

cuisineBtnEl.onclick = () => {
  if (foodPanel.classList.contains("on")) {
    foodPanel.classList.remove("on");
    return;
  }
  voicePanel.classList.remove("on");
  radioPanel.classList.remove("on");
  histPanel.classList.remove("on");
  foodPanel.classList.add("on");
};

document.addEventListener("mousedown", (e) => {
  if (!foodPanel.classList.contains("on")) return;
  if (foodPanel.contains(e.target) || cuisineBtnEl.contains(e.target)) return;
  foodPanel.classList.remove("on");
});

// AIMP-плеер инициализируем в самом конце: к этому моменту объявлены все let/const (musicShuffle, AIMP_SKINS и т.д.)
try { aimpInit(); } catch (e) { console.error("aimpInit", e); }


// ---------- AIMP-clone: модалка настроек, сортировка/фильтр, строки, drop, пауза ----------
function aimpSkinCards(selId, wrapId) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return;
  wrap.innerHTML = "";
  var keys = Object.keys(AIMP_SKINS);
  for (var ki = 0; ki < keys.length; ki++) {
    var k = keys[ki];
    var s = AIMP_SKINS[k];
    if (!s) continue;
    if (k.indexOf("user:") === 0 && !s.cls && !s.css) continue;
    var card = document.createElement("div");
    card.className = "pl-skin-card" + (aimpSkin === k ? " on" : "");
    var strip = document.createElement("div");
    strip.className = "pl-skin-strip";
    var bar = document.createElement("div");
    bar.className = "pl-skin-bar";
    strip.appendChild(bar);
    var lab = document.createElement("div");
    lab.className = "pl-skin-name";
    lab.textContent = s.name || k;
    card.appendChild(strip);
    card.appendChild(lab);
    var sb = document.createElement("button");
    sb.type = "button";
    sb.className = "pl-skin-set";
    sb.textContent = "Установить";
    sb.onclick = function () { aimpSkinApply(k, true); aimpSkinCards(selId, wrapId); aimpSettingsSave(true); };
    card.appendChild(sb);
    if (k.indexOf("user:") === 0) {
      var db = document.createElement("button");
      db.type = "button";
      db.className = "pl-skin-del";
      db.textContent = "Удалить";
      db.onclick = function () { aimpSkinDelete(k); aimpSkinCards(selId, wrapId); };
      card.appendChild(db);
    }
    wrap.appendChild(card);
  }
}
var AIMP_SECTIONS = [
  { id: "player", title: "Плеер", html: '<div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetClickPlay" checked /> запускать трек по клику</label></div><div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetRemember" checked /> запоминать последний трек</label></div><div class="pl-set-block">громкость: <input type="range" id="aimpSetVol" min="0" max="100" step="1" value="80" style="flex:1" /> <span id="aimpSetVolVal">80</span></div>' },
  { id: "playlist", title: "Плейлист", html: '<div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetNumbers" checked /> показывать номера</label></div><div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetDurations" checked /> показывать длительность</label></div><div class="pl-set-block">сортировка по умолчанию: <select id="aimpSetSortBy"><option value="default">как добавлено</option><option value="title">по названию</option><option value="artist">по исполнителю</option><option value="duration">по длительности</option><option value="path">по пути</option></select></div><div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetCounter" checked /> показывать счётчик</label></div>' },
  { id: "ui", title: "Интерфейс", html: '<div class="pl-set-block"><div id="aimpSkinCards2" class="pl-skin-cards"></div><button type="button" id="aimpSkinPick2">Загрузить скин (.css)</button></div><div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetEq" /> показывать эквалайзер</label></div><div class="pl-set-block"><label class="pl-set-row"><input type="checkbox" id="aimpSetList" checked /> показывать плейлист</label></div>' },
  { id: "about", title: "О плеере", html: '<div class="pl-set-block">Локальный плеер Байта. Версия 1.0.0. Форматы: mp3, flac, wav, ogg, m4a.<br />Сканирует папку на диске - ничего не скачивает и не передаёт.</div>' },
];
function aimpSettingsOpen() {
  var ov = document.getElementById("aimpSettings");
  if (!ov) return;
  try {
    window.bait.settingsGet().then(function (s) {
      if (!s) return;
      var g = function (id, val) { var el = document.getElementById(id); if (el && val != null) el.checked = !!val; };
      g("aimpSetClickPlay", s.plClickPlay);
      g("aimpSetRemember", s.plRememberLast);
      g("aimpSetNumbers", s.plNumbers);
      g("aimpSetDurations", s.plDurations);
      g("aimpSetCounter", s.plCounter);
      g("aimpSetEq", s.playerEqOpen);
      g("aimpSetList", s.playerListOpen);
      var v = document.getElementById("aimpSetVol");
      if (v) { v.value = String(Math.max(0, Math.min(100, Math.round((s.musicVolume || 0.8) * 100)))); document.getElementById("aimpSetVolVal").textContent = v.value; }
      var sbx = document.getElementById("aimpSetSortBy");
      if (sbx && s.plSortBy) sbx.value = s.plSortBy;
    }).catch(function () {});
  } catch (e) {}
  ov.classList.add("on");
  aimpSkinCards("aimpSkinSel", "aimpSkinCards2");
  aimpSettingsSection("player");
}
function aimpSettingsClose() { var ov = document.getElementById("aimpSettings"); if (ov) ov.classList.remove("on"); }
function aimpSettingsSection(id) {
  var list = document.getElementById("aimpSections");
  if (list) for (var i = 0; i < list.children.length; i++) list.children[i].classList.toggle("on", list.children[i].getAttribute("data-sec") === id);
  var box = document.getElementById("aimpSecContent");
  if (box) {
    var found = null;
    for (var j = 0; j < AIMP_SECTIONS.length; j++) if (AIMP_SECTIONS[j].id === id) found = AIMP_SECTIONS[j];
    box.innerHTML = (found || AIMP_SECTIONS[0]).html;
  }
  aimpSkinCards("aimpSkinSel", "aimpSkinCards2");
}
function aimpSettingsApplyLive() {
  try {
    var s = {};
    s.plClickPlay = !!document.getElementById("aimpSetClickPlay").checked;
    s.plRememberLast = !!document.getElementById("aimpSetRemember").checked;
    s.plNumbers = !!document.getElementById("aimpSetNumbers").checked;
    s.plDurations = !!document.getElementById("aimpSetDurations").checked;
    s.plCounter = !!document.getElementById("aimpSetCounter").checked;
    s.plSortBy = document.getElementById("aimpSetSortBy").value;
    s.playerEqOpen = !!document.getElementById("aimpSetEq").checked;
    s.playerListOpen = !!document.getElementById("aimpSetList").checked;
    var v = Math.max(0, Math.min(100, Number(document.getElementById("aimpSetVol").value))) / 100;
    s.musicVolume = v;
    window.bait.settingsSet(s);
    try { if (window.musicSetVolume) window.musicSetVolume(v, false); } catch (e) {}
    aimpPlNumbersOn = !!s.plNumbers;
    aimpPlDurationsOn = !!s.plDurations;
    aimpPlCounterOn = !!s.plCounter;
    aimpPlSortBy = s.plSortBy || "default";
    var eq = document.querySelector(".pl-eq");
    if (eq) eq.style.display = s.playerEqOpen ? "" : "none";
    var pl = document.getElementById("plPlaylistBox");
    if (pl) pl.style.display = s.playerListOpen ? "" : "none";
    aimpRowsPolish();
  } catch (e) {}
}
function aimpSettingsOk() { aimpSettingsApplyLive(); aimpSettingsClose(); }
function aimpSettingsSave(shallow) { aimpSettingsApplyLive(); if (!shallow) {} }
var aimpPlSortBy = "default", aimpPlSortDir = "asc";
var aimpPlNumbersOn = true, aimpPlDurationsOn = true, aimpPlCounterOn = true;
function aimpPlSortKey(t, by) {
  if (by === "artist") return String(t && t.artist || t.title || "").toLowerCase();
  if (by === "duration") return Number(t && t.duration) || 0;
  if (by === "path") return String(t && t.path || "").toLowerCase();
  return String(t && t.title || t.path || "").toLowerCase();
}
function aimpPlSort(list, by, dir) {
  var d = dir === "desc" ? -1 : 1;
  var copy = (list || []).slice();
  if (!by || by === "default") return copy;
  copy.sort(function (a, b) { var ka = aimpPlSortKey(a, by), kb = aimpPlSortKey(b, by); if (ka === kb) return 0; var na = Number(ka), nb = Number(kb); if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return d * (na < nb ? -1 : 1); return d * (String(ka) < String(kb) ? -1 : 1); });
  return copy;
}
function aimpPlMatch(t, q) {
  var s = String(q || "").toLowerCase().replace(/ё/g, "е").trim();
  if (!s) return true;
  var hay = [t.title, t.artist, t.album, t.path].map(function (x) { return String(x || "").toLowerCase().replace(/ё/g, "е"); }).join("\u0001");
  return hay.indexOf(s) >= 0;
}
function aimpPlSortApply(by, dir) { aimpPlSortBy = by || "default"; aimpPlSortDir = dir || "asc"; try { window.bait.settingsSet({ plSortBy: aimpPlSortBy, plSortDir: aimpPlSortDir }); } catch (e) {} aimpRowsPolish(); }
function aimpPlayPath(path) {
  if (!path) return;
  var list = (typeof plTrackList === "function" && plTrackList()) || window.localAll || window.musicQueue || [];
  var t = null;
  for (var i = 0; i < list.length; i++) { var x = list[i]; if (x && String(x.path || "") === String(path)) { t = x; break; } }
  if (!t) for (var j = 0; j < list.length; j++) { var y = list[j]; if (y && String(y.path || y.file || "").endsWith(String(path))) { t = y; break; } }
  if (!t) return;
  var idx = list.indexOf(t);
  if (idx < 0) idx = 0;
  if (window.musicQueue) window.musicQueue = list.slice();
  if (typeof window.musicPlayTrack === "function") { window.musicIdx = idx; window.musicPlayTrack(t); }
  if (typeof plPaint === "function") plPaint();
  aimpRowsPolish();
}
function aimpFmtDurSec(sec) { var m = Math.floor(Number(sec) || 0); if (!Number.isFinite(m) || m < 0) return "0:00"; return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); }
function aimpRowsPolish() {
  var el = document.getElementById("musicLocalList") || document.getElementById("plPlaylist");
  if (!el) return;
  var rows = el.querySelectorAll("button, .pl-row");
  var i = 0;
  rows.forEach(function (r) {
    r.classList.remove("pl-current", "pl-last", "pl-even", "pl-odd");
    if (i % 2 === 1) r.classList.add("pl-odd"); else r.classList.add("pl-even");
    var tx = String(r.textContent || "");
    var c = window.musicCur || null;
    if (c && tx && String(c.title || "").trim() && tx.indexOf(String(c.title).trim()) >= 0) r.classList.add("pl-current");
    if (window.musicLastTrack && tx.indexOf(String(window.musicLastTrack.title || "")) >= 0) r.classList.add("pl-last");
    i++;
  });
  var ctr = document.getElementById("plCounter");
  if (ctr) {
    var list2 = (typeof plTrackList === "function" && plTrackList()) || window.localAll || window.musicQueue || [];
    var mm = 0;
    list2.forEach(function (x) { if (x && Number(x.duration)) mm += Math.floor(Number(x.duration) / 60); });
    ctr.textContent = list2.length + " треков - " + aimpFmtDurSec(mm * 60);
  }
  var cur = el.querySelector(".pl-current");
  if (cur && cur.scrollIntoView) try { cur.scrollIntoView({ block: "nearest" }); } catch (e) {}
}
function aimpShellWire() {
  var eq = document.getElementById("musicEq");
  var wrap = document.querySelector(".pl-eq");
  if (eq && wrap && !wrap.contains(eq)) wrap.appendChild(eq);
  var eqBtn = document.getElementById("plEqToggle");
  if (eqBtn) eqBtn.onclick = function () { var o = document.querySelector(".pl-eq"); if (o) { o.style.display = o.style.display === "none" ? "" : "none"; try { window.bait.settingsSet({ playerEqOpen: o.style.display !== "none" }); } catch (e) {} } };
  var listBtn = document.getElementById("plListToggle");
  if (listBtn) listBtn.onclick = function () { var b = document.getElementById("plPlaylistBox"); if (b) { b.style.display = b.style.display === "none" ? "" : "none"; try { window.bait.settingsSet({ playerListOpen: b.style.display !== "none" }); } catch (e) {} } };
  var gear = document.getElementById("aimpGear");
  if (gear) gear.onclick = aimpSettingsOpen;
  var ov = document.getElementById("aimpSettings");
  if (ov) {
    var cb = document.getElementById("aimpSettingsClose");
    if (cb) cb.onclick = aimpSettingsClose;
    var ok = document.getElementById("aimpSettingsOk");
    if (ok) ok.onclick = aimpSettingsOk;
    var canc = document.getElementById("aimpSettingsCancel");
    if (canc) canc.onclick = aimpSettingsClose;
    var ap = document.getElementById("aimpSettingsApply");
    if (ap) ap.onclick = aimpSettingsApplyLive;
    var lst = document.getElementById("aimpSections");
    if (lst) lst.addEventListener("click", function (ev) { var li = ev.target && (ev.target.closest ? ev.target.closest("li") : null); if (li) aimpSettingsSection(li.getAttribute("data-sec")); });
    var l2 = document.getElementById("aimpSkinPick2");
    let users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && x.name && x.css && /--pl-/.test(x.css));
  }
  var sortSel = document.getElementById("aimpSetSortBy");
  if (sortSel) sortSel.onchange = function () { aimpPlSortApply(sortSel.value, aimpPlSortDir); };
  var fast = document.getElementById("plSearch");
  if (fast) fast.oninput = function () { aimpRowsPolish(); };
  var fast2 = document.getElementById("musicLocalSearch");
  if (fast2) fast2.oninput = function () { aimpRowsPolish(); };
  var zones = [document.getElementById("musicPanel")].concat(Array.from(document.querySelectorAll(".pl-playlist")));
  zones.forEach(function (z) {
    if (!z || z.dataset.dropWired) return;
    z.dataset.dropWired = "1";
    z.addEventListener("dragover", function (ev) { ev.preventDefault(); z.classList.add("pl-dragover"); });
    z.addEventListener("dragleave", function (ev) { ev.preventDefault(); z.classList.remove("pl-dragover"); });
    z.addEventListener("drop", function (ev) {
      ev.preventDefault();
      z.classList.remove("pl-dragover");
      if (!ev.dataTransfer) return;
      var items = ev.dataTransfer.items || [];
      var files = ev.dataTransfer.files || [];
      var paths = [];
      if (items.length) {
        for (var i = 0; i < items.length; i++) { var f = items[i].getAsFile ? items[i].getAsFile() : null; if (f && window.bait && window.bait.filePathOf) { var p = window.bait.filePathOf(f); if (p) paths.push(p); } }
      } else {
        for (var k = 0; k < files.length; k++) { var p2 = window.bait && window.bait.filePathOf ? window.bait.filePathOf(files[k]) : null; if (p2) paths.push(p2); }
      }
      if (paths.length && window.bait && window.bait.musicAddPaths) window.bait.musicAddPaths(paths);
    });
  });
  try { aimpSettingsApplyLive(); } catch (e) {}
  aimpRowsPolish();
}
function aimpTogglePlayFixed() {
  if (musicPlaying) { try { musicAudio.pause(); } catch (e) {} musicPlaying = false; musicPaint(); return; }
  if (musicAudio && musicCur && musicAudio.currentTime >= 0 && musicAudio.src && !musicAudio.ended) { try { musicAudio.play(); } catch (e) {} musicPlaying = true; musicPaint(); return; }
  if (musicAudio && musicCur && musicAudio.ended) { musicAudio.currentTime = 0; try { musicAudio.play(); } catch (e) {} musicPlaying = true; musicPaint(); return; }
  if (musicCur && typeof musicPlayTrack === "function") { musicPlayTrack(musicCur); return; }
  if (musicQueue && musicQueue.length) { musicIdx = 0; if (typeof musicPlayTrack === "function") musicPlayTrack(musicQueue[0]); return; }
  var s = document.getElementById("musicSearch") || document.getElementById("plSearch");
  if (s) s.focus();
}

try { aimpShellWire(); } catch (e) {}

// ---------- AIMP-clone: плейлист, вкладки, меню, настройки, пауза, drop ----------
// состояние (глобальные, подхватываются существующим кодом плеера)
var aimpTrackCache = (window.aimpTrackCache || {});
window.plActive = (window.plActive || "");
var aimpPlSelPath = (window.aimpPlSelPath || "");
var aimpPlSortBy = (window.aimpPlSortBy || "default");
var aimpPlSortDir = (window.aimpPlSortDir || "asc");
var aimpPlNumbersOn = true, aimpPlDurationsOn = true, aimpPlCounterOn = true;
var aimpPlClickPlay = true;
var aimpPlSearchQ = "";
var aimpPlAdv = { title: "", artist: "", album: "" };
var aimpPlExtraList = (window.aimpPlExtraList || []); // треки для plActive=""
function aimpPlIdNew() { return "pl" + Date.now().toString(36) + Math.floor(Math.random() * 1000); }
function aimpPlSettings() { return (window.bait && window.bait.settingsGet ? null : null) || {}; }
// видимый список (чистая функция + состояние)
function aimpPlBase() {
  var list = [];
  if (plActive === "") {
    var hidden = {};
    try { var hs = []; for (var i = 0; i < hs.length; i++) hidden[String(hs[i])] = 1; } catch (e) {}
    var base = (typeof localAll !== "undefined" && localAll) || [];
    for (var j = 0; j < base.length; j++) { var bb = base[j]; if (bb && bb.path && !hidden[String(bb.path)]) list.push(bb); }
    var extra = [];
    try { extra = []; } catch (e) {}
    for (var k = 0; k < extra.length; k++) { var p = String(extra[k] || ""); if (!p || hidden[p]) continue; var t = aimpTrackCache[p] || (typeof musicFindLocal === "function" ? null : null); if (!t) t = { path: p, title: p.split(/[\\/]/).pop().replace(/\.[^.]+$/, ""), artist: "", source: "local" }; if (!t.path) t.path = p; list.push(t); }
  } else {
    var pls = []; try { pls = []; } catch (e) {}
    var pl = null; for (var a = 0; a < pls.length; a++) { if (pls[a] && pls[a].id === plActive) { pl = pls[a]; break; } }
    var trs = (pl && pl.tracks) || [];
    for (var b = 0; b < trs.length; b++) { var pp = String(trs[b] || ""); if (!pp) continue; var tt = aimpTrackCache[pp] || { path: pp, title: pp.split(/[\\/]/).pop().replace(/\.[^.]+$/, ""), artist: "", source: "local" }; if (!tt.path) tt.path = pp; list.push(tt); }
  }
  return list;
}
function aimpPlTracks() {
  var list = aimpPlBase();
  var q = String(aimpPlSearchQ || "").toLowerCase().replace(/ё/g, "е").trim();
  var at = String(aimpPlAdv.title || "").toLowerCase().trim();
  var aa = String(aimpPlAdv.artist || "").toLowerCase().trim();
  var ab = String(aimpPlAdv.album || "").toLowerCase().trim();
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    var hayT = [t.title, t.artist, t.album, t.path].map(function (x) { return String(x || "").toLowerCase().replace(/ё/g, "е"); }).join("\u0001");
    if (q && hayT.indexOf(q) < 0) continue;
    if (at && String(t.title || "").toLowerCase().indexOf(at) < 0) continue;
    if (aa && String(t.artist || "").toLowerCase().indexOf(aa) < 0) continue;
    if (ab && String(t.album || "").toLowerCase().indexOf(ab) < 0) continue;
    out.push(t);
  }
  if (aimpPlSortBy && aimpPlSortBy !== "default") out = aimpPlSort(out, aimpPlSortBy, aimpPlSortDir);
  return out;
}
function aimpDurTotal(list) { var s = 0; for (var i = 0; i < list.length; i++) if (list[i] && Number(list[i].duration)) s += Number(list[i].duration); return Math.floor(s); }
function aimpFmtDur(s) { var m = Math.floor(Number(s) || 0); if (m < 0) return "0:00"; if (m < 3600) return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); var h = Math.floor(m / 3600); var mm = m % 3600; return h + ":" + String(Math.floor(mm / 60)).padStart(2, "0") + ":" + String(mm % 60).padStart(2, "0"); }
function aimpPlRender() {
  var el = document.getElementById("plPlaylist");
  if (!el) return;
  var list = aimpPlTracks();
  el.innerHTML = "";
  var cpl = (window.musicCur && (window.musicCur.id || window.musicCur.path)) || null;
  var last = (window.musicLastTrack && (window.musicLastTrack.id || window.musicLastTrack.path)) || null;
  var curKey = cpl ? String(cpl) : "";
  var lastKey = last ? String(last) : "";
  var nums = aimpPlNumbersOn;
  var durs = aimpPlDurationsOn;
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    var row = document.createElement("div");
    row.className = "pl-row";
    var key = t.id || t.path || "";
    row.dataset.path = String(t.path || "");
    if (key && (curKey === String(key) || curKey === String(t.path))) row.classList.add("pl-current");
    if (key && (lastKey === String(key) || lastKey === String(t.path))) row.classList.add("pl-last");
    if (i % 2 === 1) row.classList.add("pl-odd");
    if (nums) { var n = document.createElement("span"); n.className = "pl-num"; n.textContent = String(i + 1); row.appendChild(n); }
    var title = document.createElement("span");
    title.className = "pl-title";
    title.textContent = (t.artist ? String(t.artist) + " - " : "") + String(t.title || t.path || "трек");
    row.appendChild(title);
    if (durs) { var d = document.createElement("span"); d.className = "pl-dur"; d.textContent = t.duration ? aimpFmtDur(Number(t.duration)) : ""; row.appendChild(d); }
    var p = String(t.path || "");
    row.addEventListener("click", (function (path, idx) { return function () { aimpPlRowClick(path, idx); }; })(p, i));
    el.appendChild(row);
  }
  aimpPlCounter(list.length);
  var pe = document.getElementById("plEmpty");
  if (pe) pe.style.display = list.length ? "none" : "";
  // автоскролл к текущей
  var cur = el.querySelector(".pl-current");
  if (cur && cur.scrollIntoView) try { cur.scrollIntoView({ block: "nearest" }); } catch (e) {}
}
function aimpPlCounter(n) { var c = document.getElementById("plCounter"); if (!c) return; var list = aimpPlTracks(); c.textContent = list.length + " треков - " + aimpFmtDur(aimpDurTotal(list)); }
function aimpPlRowClick(path, idx) {
  aimpPlSelPath = String(path || "");
  if (aimpPlClickPlay === false) { aimpPlRender(); return; }
  var list = aimpPlTracks();
  var t = list[idx] || null;
  if (!t) { for (var i = 0; i < list.length; i++) if (String(list[i].path || "") === String(path)) { t = list[i]; idx = i; break; } }
  if (!t) return;
  var av = aimpPlTracks();
  if (window.musicQueue) window.musicQueue = av.slice();
  window.musicIdx = idx;
  if (window.musicCur && String(window.musicCur.path || window.musicCur.id || "") === String(t.path || t.id || "")) {
    if (musicPlaying) { try { musicAudio.pause(); } catch (e) {} musicPlaying = false; } else { try { musicAudio.play(); } catch (e) {} musicPlaying = true; }
    musicPaint(); aimpPlRender(); return;
  }
  if (typeof musicPlayTrack === "function") musicPlayTrack(t);
  aimpPlRender();
}
function aimpPlTabsRender() {
  var box = document.getElementById("plTabs");
  if (!box) return;
  box.innerHTML = "";
  var my = document.createElement("div");
  my.className = "pl-tab" + (plActive === "" ? " on" : "");
  my.dataset.pl = "";
  my.textContent = "Моя папка";
  my.onclick = function () { plActive = ""; aimpPlSave(); aimpPlRender(); aimpPlTabsRender(); };
  box.appendChild(my);
  var pls = []; try { pls = []; } catch (e) {}
  for (var i = 0; i < pls.length; i++) { (function (pl) { if (!pl) return; var t = document.createElement("div"); t.className = "pl-tab" + (plActive === pl.id ? " on" : ""); t.dataset.pl = pl.id; var lab = document.createElement("span"); lab.textContent = pl.name || "плейлист"; t.appendChild(lab); var x = document.createElement("span"); x.className = "pl-tab-del"; x.textContent = "x"; x.title = "удалить плейлист"; x.onclick = function (ev) { ev.stopPropagation(); aimpPlAskDelete(pl.id); }; t.appendChild(x); t.ondblclick = function () { aimpPlRename(pl.id); }; t.onclick = function () { plActive = pl.id; aimpPlSave(); aimpPlRender(); aimpPlTabsRender(); }; box.appendChild(t); })(pls[i]); }
  var plus = document.createElement("button");
  plus.id = "plTabNew"; plus.type = "button"; plus.className = "aimp-ctrl"; plus.textContent = "+"; plus.title = "новый плейлист";
  plus.onclick = function () { aimpPlNew(); };
  box.appendChild(plus);
}
function aimpPlSave() { try { var pls = []; window.bait && window.bait.settingsSet && window.bait.settingsSet({ playlists: pls, playlistActive: plActive }); _compatNop(); } catch (e) {} }
function aimpPlNew(name) {
  if (typeof name === "undefined") { aimpPlModal("Новый плейлист", "", function (v) { if (!v) return; aimpPlNew(v); }); return; }
  var pls = []; try { pls = []; } catch (e) {}
  var rec = { id: aimpPlIdNew(), name: String(name || "Плейлист"), tracks: [] };
  pls.push(rec);
  _compatNop();
  plActive = rec.id;
  aimpPlSave();
  aimpPlTabsRender();
  aimpPlRender();
}
function aimpPlRename(id) {
  var pls = []; try { pls = []; } catch (e) {}
  var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === id) pl = pls[i];
  if (!pl) return;
  aimpPlModal("Переименовать", pl.name || "", function (v) { if (!v) return; pl.name = String(v || "Плейлист"); _compatNop(); aimpPlTabsRender(); });
}
function aimpPlDup(id) {
  var pls = []; try { pls = []; } catch (e) {}
  var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === id) pl = pls[i];
  if (!pl) return;
  var rec = { id: aimpPlIdNew(), name: (pl.name || "Плейлист") + " (копия)", tracks: (pl.tracks || []).slice() };
  pls.push(rec);
  _compatNop();
  aimpPlTabsRender();
}
function aimpPlAskDelete(id) {
  var pls = []; try { pls = []; } catch (e) {}
  var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === id) pl = pls[i];
  var msg = pl ? ("Удалить плейлист «" + (pl.name || id) + "»?") : "Удалить плейлист?";
  aimpPlConfirm(msg, function (yes) { if (!yes) return; var rest = pls.filter(function (x) { return !x || x.id !== id; }); _compatNop(); if (plActive === id) plActive = ""; aimpPlSave(); aimpPlTabsRender(); aimpPlRender(); });
}
function aimpPlModal(title, val, cb) {
  var m = document.getElementById("plModal"); var inp = document.getElementById("plModalInput");
  if (!m) { if (cb) cb(val); return; }
  if (inp) inp.value = val || "";
  var ok = document.getElementById("plModalOk");
  if (ok) ok.onclick = function () { var v = inp ? inp.value : ""; m.classList.remove("on"); if (cb) cb(v); };
  var c = document.getElementById("plModalCancel");
  if (c) c.onclick = function () { m.classList.remove("on"); if (cb) cb(null); };
  m.classList.add("on");
  if (inp) try { inp.focus(); } catch (e) {}
}
function aimpPlConfirm(text, cb) {
  var m = document.getElementById("plConfirm"); var t = document.getElementById("plConfirmText");
  if (t) t.textContent = text || "";
  var y = document.getElementById("plConfirmYes");
  if (y) y.onclick = function () { m.classList.remove("on"); if (cb) cb(true); };
  var n = document.getElementById("plConfirmNo");
  if (n) n.onclick = function () { m.classList.remove("on"); if (cb) cb(false); };
  m.classList.add("on");
}
function aimpPlInfo(text) { var m = document.getElementById("plInfoModal"); var t = document.getElementById("plInfoText"); if (t) t.textContent = text || ""; var c = document.getElementById("plInfoClose"); if (c) c.onclick = function () { m.classList.remove("on"); }; m.classList.add("on"); }
function plMenuShow(btn, items) {
  var m = document.getElementById("plMenu");
  if (!m) return;
  m.innerHTML = "";
  items = items || [];
  for (var i = 0; i < items.length; i++) { (function (it) { if (!it) return; var b = document.createElement("button"); b.type = "button"; b.className = "pl-menu-item"; if (it.disabled) b.disabled = true; b.textContent = it.label || ""; b.onclick = function () { m.classList.remove("on"); if (it.fn) it.fn(); }; m.appendChild(b); })(items[i]); }
  var r = btn ? btn.getBoundingClientRect() : { left: 120, top: 120 };
  m.style.left = (r.left || 0) + "px";
  m.style.top = (r.bottom || 0) + "px";
  m.classList.add("on");
  if (!window._plMenuEsc) {
    window._plMenuEsc = 1;
    document.addEventListener("click", function (ev) { var mm = document.getElementById("plMenu"); if (mm && mm.classList.contains("on") && !mm.contains(ev.target)) mm.classList.remove("on"); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { var mm = document.getElementById("plMenu"); if (mm) mm.classList.remove("on"); } });
  }
}
function aimpPlAddPaths(paths) {
  return new Promise(function (resolve, reject) {
    var bait = window.bait || {};
    if (!bait.musicAddPaths) return reject(new Error("нет IPC music-add-paths"));
    bait.musicAddPaths(paths).then(function (r) {
      var tracks = (r && r.tracks && r.tracks.length) ? r.tracks : ((r && r.paths && r.paths.length) ? r.paths.map(function (x) { return { path: String(x || "") }; }) : []);
      for (var i = 0; i < tracks.length; i++) { var tr = tracks[i]; if (tr && tr.path) aimpTrackCache[String(tr.path)] = tr; }
      var added = 0;
      if (plActive === "") {
        var ex = [];
        var hidden = {};
        try { var hs = []; for (var h = 0; h < hs.length; h++) hidden[String(hs[h])] = 1; } catch (e) {}
        var exSet = {};
        for (var e = 0; e < ex.length; e++) exSet[String(ex[e])] = 1;
        for (var k = 0; k < tracks.length; k++) { var p = String(tracks[k].path || ""); if (!p || hidden[p] || exSet[p]) continue; ex.push(p); exSet[p] = 1; added++; }
        _compatNop();
      } else {
        var pls = [];
        var pl = null; for (var a = 0; a < pls.length; a++) if (pls[a] && pls[a].id === plActive) pl = pls[a];
        if (pl) { var pset = {}; for (var b = 0; b < (pl.tracks || []).length; b++) pset[String(pl.tracks[b])] = 1; for (var c = 0; c < tracks.length; c++) { var pp = String(tracks[c].path || ""); if (!pp || pset[pp]) continue; pl.tracks.push(pp); pset[pp] = 1; added++; } _compatNop(); }
      }
      aimpPlSave();
      aimpPlRender();
      if (typeof aimpToastMsg === "function") aimpToastMsg("Добавлено " + added + " треков", 2200);
      resolve(added);
    }).catch(function (e) { try { if (typeof aimpToastMsg === "function") aimpToastMsg("Ошибка добавления: " + (e && e.message || e), 3000); } catch (e2) {} reject(e); });
  });
}
function aimpToastMsg(m, ms) { var el = document.getElementById("toast"); if (!el) return; el.textContent = m; el.classList.add("on"); setTimeout(function () { el.classList.remove("on"); }, ms || 2000); }
function aimpPlAddPathsFiles(paths) { if (!paths || !paths.length) return; aimpPlAddPaths(paths); }
function aimpPlRemoveSel() {
  var path = String(aimpPlSelPath || "");
  if (!path) { aimpToastMsg("выберите трек в списке", 1800); return; }
  if (plActive === "") {
    try { var hs = []; if (hs.indexOf(path) < 0) { hs.push(path); _compatNop(); } var ex = []; var ex2 = ex.filter(function (p) { return String(p) !== path; }); _compatNop(); } catch (e) {}
  } else {
    var pls = [];
    var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === plActive) pl = pls[i];
    if (pl) { pl.tracks = (pl.tracks || []).filter(function (p) { return String(p) !== path; }); _compatNop(); }
  }
  aimpPlSelPath = "";
  aimpPlSave();
  aimpPlRender();
}
function aimpPlClear() {
  aimpPlConfirm("Очистить плейлист?", function (yes) {
    if (!yes) return;
    if (plActive === "") {
      try { var ex = []; var hs = []; for (var i = 0; i < ex.length; i++) if (hs.indexOf(String(ex[i])) < 0) hs.push(String(ex[i])); _compatNop(); _compatNop(); } catch (e) {}
    } else {
      var pls = [];
      var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === plActive) pl = pls[i];
      if (pl) { pl.tracks = []; _compatNop(); }
    }
    aimpPlSave();
    aimpPlRender();
  });
}
function aimpPlExportM3u() {
  var list = aimpPlTracks();
  var lines = ["#EXTM3U"];
  for (var i = 0; i < list.length; i++) { var t = list[i]; var secs = Number(t.duration) || 0; var artist = String(t.artist || ""); var title = String(t.title || t.path || "трек"); lines.push("#EXTINF:" + Math.floor(secs) + "," + (artist ? artist + " - " : "") + title); lines.push(String(t.path || t.url || "")); }
  var name = (plActive === "" ? "Моя папка" : "playlist") + ".m3u";
  if (window.bait && window.bait.musicM3uExport) window.bait.musicM3uExport(name, lines.join("\n"));
  else aimpToastMsg("IPC экспорта недоступен", 2000);
}
function aimpPlImportM3u() {
  if (window.bait && window.bait.musicM3uImport) window.bait.musicM3uImport().then(function (r) { var paths = (r && r.paths) || (r && r.ok && r.paths) || []; if (paths.length) aimpPlAddPaths(paths); else aimpToastMsg("пусто", 1800); }).catch(function () { aimpToastMsg("ошибка импорта", 2000); });
  else aimpToastMsg("IPC импорта недоступен", 2000);
}
function aimpPlInfoShow() { var list = aimpPlTracks(); aimpPlInfo("Плейлист: " + (plActive === "" ? "Моя папка" : "плейлист") + "\nТреков: " + list.length + "\nДлительность: " + aimpFmtDur(aimpDurTotal(list))); }
function aimpPlTrackInfo() { var p = aimpPlSelPath || (window.musicCur && window.musicCur.path); if (!p) { aimpPlInfo("Нет выбранного трека"); return; } var t = aimpTrackCache[p] || {}; aimpPlInfo("Трек: " + (t.title || t.path || p) + "\nИсполнитель: " + (t.artist || "-") + "\nАльбом: " + (t.album || "-") + "\nДлительность: " + (t.duration ? aimpFmtDur(Number(t.duration)) : "-") + "\nБитрейт: " + (t.bitrate || "-") + "\nПуть: " + p); }
function aimpPlPlayNext() { if (!musicQueue || !musicQueue.length) return; var st = (typeof musicShuffle !== "undefined" && musicShuffle) ? Math.floor(Math.random() * musicQueue.length) : (musicIdx + 1); if (st >= 0 && st < musicQueue.length) { musicIdx = st; if (typeof musicPlayTrack === "function") musicPlayTrack(musicQueue[st]); } }
// единое воспроизведение с починкой паузы
function aimpPlayToggle() {
  if (musicPlaying) { try { musicAudio.pause(); } catch (e) {} musicPlaying = false; musicPaint(); aimpPlRender(); return; }
  if (musicAudio && musicCur && musicAudio.currentTime >= 0 && musicAudio.src && !musicAudio.ended) { try { musicAudio.play(); } catch (e) {} musicPlaying = true; musicPaint(); aimpPlRender(); return; }
  if (musicAudio && musicCur && musicAudio.ended) { musicAudio.currentTime = 0; try { musicAudio.play(); } catch (e) {} musicPlaying = true; musicPaint(); aimpPlRender(); return; }
  if (musicCur && typeof musicPlayTrack === "function") { musicPlayTrack(musicCur); return; }
  var list = aimpPlTracks();
  if (list.length) { musicIdx = 0; if (window.musicQueue) window.musicQueue = list.slice(); if (typeof musicPlayTrack === "function") musicPlayTrack(list[0]); }
  else { var s = document.getElementById("musicSearch") || document.getElementById("plSearch"); if (s) s.focus(); }
}
// конец трека: 2=один, 1=весь список, 0=стоп
function aimpOnEnded() {
  try { if (typeof musicAudio !== "undefined" && musicAudio) { if (musicRepeat === 2 && musicCur) { musicAudio.currentTime = 0; var pp = musicAudio.play(); if (pp && pp.catch) pp.catch(function () {}); musicPlaying = true; musicPaint(); return; } } } catch (e) {}
  if (musicRepeat === 1) { musicIdx = -1; musicStep(1); return; }
  if (musicQueue && musicIdx != null && musicIdx + 1 < musicQueue.length) { musicStep(1); return; }
  try { if (typeof musicAudio !== "undefined" && musicAudio) { musicAudio.pause(); musicAudio.currentTime = 0; } } catch (e) {}
  musicPlaying = false;
  musicPaint();
  aimpPlRender();
}
// повтор 0->1->2->0 + shuffle persist
function aimpCycleRepeatLabel(m) { m = Number(m) || 0; if (m === 1) return "повтор: весь список"; if (m === 2) return "повтор: один"; return "повтор: выкл"; }
function aimpCycleRepeat() {
  musicRepeat = musicRepeat >= 2 ? 0 : (musicRepeat + 1);
  try { window.bait.settingsSet({ musicRepeat: musicRepeat }); } catch (e) {}
  var b = document.getElementById("aimpRepeat");
  if (b) { b.textContent = aimpCycleRepeatLabel(musicRepeat); b.classList.toggle("on", musicRepeat > 0); }
  if (typeof plPaint === "function") plPaint();
}
function aimpToggleShuffle() {
  musicShuffle = !musicShuffle;
  try { window.bait.settingsSet({ musicShuffle: musicShuffle }); } catch (e) {}
  var b = document.getElementById("aimpShuffle");
  if (b) { b.classList.toggle("on", !!musicShuffle); }
}
function aimpPlApplySort(by, dir) { aimpPlSortBy = by; aimpPlSortDir = dir; try { window.bait.settingsSet({ plSortBy: aimpPlSortBy, plSortDir: aimpPlSortDir }); } catch (e) {} aimpPlRender(); }
function aimpPlApplySettings(s) {
  s = s || {};
  aimpPlNumbersOn = s.plNumbers !== false;
  aimpPlDurationsOn = s.plDurations !== false;
  aimpPlCounterOn = s.plCounter !== false;
  aimpPlClickPlay = s.plClickPlay !== false;
  aimpPlRememberLast = !!s.plRememberLast;
  var eq = document.getElementById("plEqBox");
  if (eq) eq.style.display = (s.playerEqOpen ? "" : "none");
  var plb = document.getElementById("plPlaylistBox");
  if (plb) plb.style.display = (s.playerListOpen === false ? "none" : "");
  var qb = document.getElementById("plEqToggle");
  if (qb) qb.classList.toggle("on", !!s.playerEqOpen);
  var lb = document.getElementById("plListToggle");
  if (lb) lb.classList.toggle("on", s.playerListOpen !== false);
  if (s.musicVolume != null && typeof musicSetVolume === "function") try { musicSetVolume(Number(s.musicVolume), false); } catch (e) {}
  aimpPlSortBy = s.plSortBy || "default";
  aimpPlSortDir = s.plSortDir || "asc";
  aimpPlRender();
}
function aimpAppInit() {
  // поиск/вкладки/панели
  var search = document.getElementById("plSearch") || document.getElementById("musicLocalSearch");
  if (search && !search.dataset.wired) { search.dataset.wired = "1"; search.oninput = function () { aimpPlSearchQ = search.value || ""; aimpPlRender(); }; }
  var adv = document.getElementById("plAdvSearch");
  if (adv) adv.style.display = "none";
  var lupa = document.getElementById("plLupaBtn");
  if (lupa) lupa.onclick = function () { var a = document.getElementById("plAdvSearch"); if (a) a.style.display = a.style.display === "none" ? "" : "none"; };
  var go = document.getElementById("advSearchGo");
  if (go) go.onclick = function () { aimpPlAdv.title = valOf("advTitle"); aimpPlAdv.artist = valOf("advArtist"); aimpPlAdv.album = valOf("advAlbum"); aimpPlRender(); };
  var rst = document.getElementById("advSearchReset");
  if (rst) rst.onclick = function () { ["advTitle", "advArtist", "advAlbum"].forEach(function (id) { var e = document.getElementById(id); if (e) e.value = ""; }); aimpPlAdv = { title: "", artist: "", album: "" }; aimpPlRender(); };
  function valOf(id) { var e = document.getElementById(id); return e ? e.value : ""; }
  // вкладки
  aimpPlTabsRender();
  // кнопки
  wire("plAddBtn", function () { plMenuShow(document.getElementById("plAddBtn"), [{ label: "Добавить файлы...", fn: function () { if (window.bait && window.bait.musicAddFiles) window.bait.musicAddFiles().then(function (r) { var p = (r && r.paths) || []; if (p.length) aimpPlAddPaths(p); }).catch(function () {}); } }, { label: "Добавить папку...", fn: function () { if (window.bait && window.bait.musicAddFolder) window.bait.musicAddFolder().then(function (r) { var p = (r && r.paths) || []; if (p.length) aimpPlAddPaths(p); }).catch(function () {}); } }, { label: "Добавить все из папки музыки", fn: function () { var all = (typeof localAll !== "undefined" && localAll) || []; if (!all.length) { aimpToastMsg("папка музыки пуста/не просканирована", 2000); return; } var paths = all.filter(function (x) { return x && x.path; }).map(function (x) { return String(x.path); }); if (paths.length) aimpPlAddPaths(paths); } }]); });
  wire("plMinusBtn", function () { plMenuShow(document.getElementById("plMinusBtn"), [{ label: "Удалить выбранный трек", fn: aimpPlRemoveSel }, { label: "Очистить плейлист", fn: aimpPlClear }]); });
  wire("plMoreBtn", function () { plMenuShow(document.getElementById("plMoreBtn"), [{ label: "Информация о плейлисте", fn: aimpPlInfoShow }, { label: "Свойства трека", fn: aimpPlTrackInfo }, { label: "Экспорт плейлиста (.m3u)", fn: aimpPlExportM3u }, { label: "Импорт плейлиста (.m3u)", fn: aimpPlImportM3u }]); });
  wire("plSortBtn", function () { plMenuShow(document.getElementById("plSortBtn"), [{ label: "По умолчанию", fn: function () { aimpPlApplySort("default", aimpPlSortDir); } }, { label: "По названию", fn: function () { aimpPlApplySort("title", aimpPlSortDir); } }, { label: "По исполнителю", fn: function () { aimpPlApplySort("artist", aimpPlSortDir); } }, { label: "По длительности", fn: function () { aimpPlApplySort("duration", aimpPlSortDir); } }, { label: "По пути", fn: function () { aimpPlApplySort("path", aimpPlSortDir); } }, { label: "Направление: по возрастанию", fn: function () { aimpPlApplySort(aimpPlSortBy, "asc"); } }, { label: "Направление: по убыванию", fn: function () { aimpPlApplySort(aimpPlSortBy, "desc"); } }]); });
  wire("plFileBtn", function () { plMenuShow(document.getElementById("plFileBtn"), [{ label: "Новый плейлист", fn: aimpPlNew }, { label: "Переименовать...", fn: function () { if (plActive) aimpPlRename(plActive); else aimpToastMsg("выберите плейлист", 1800); } }, { label: "Дублировать", fn: function () { if (plActive) aimpPlDup(plActive); else aimpToastMsg("выберите плейлист", 1800); } }, { label: "Удалить плейлист", fn: function () { if (plActive) aimpPlAskDelete(plActive); else aimpToastMsg("выберите плейлист", 1800); } }, { label: "Моя папка", fn: function () { plActive = ""; aimpPlSave(); aimpPlTabsRender(); aimpPlRender(); } }]); });
  wire("plTabNew", aimpPlNew);
  // превью вкладок рендер кнопок транспорта/громкости/скина/настроек
  wire("aimpShuffle", aimpToggleShuffle);
  wire("aimpRepeat", aimpCycleRepeat);
  wire("aimpPrev", function () { if (typeof musicStep === "function") musicStep(-1); });
  wire("aimpPlay", aimpPlayToggle);
  wire("aimpStop", function () { if (typeof musicStopNow === "function") musicStopNow(); });
  wire("aimpNext", function () { if (typeof musicStep === "function") musicStep(1); });
  wire("plEqToggle", function () { var o = document.getElementById("plEqBox"); if (!o) return; o.style.display = o.style.display === "none" ? "" : "none"; try { window.bait.settingsSet({ playerEqOpen: o.style.display !== "none" }); } catch (e) {} var b = document.getElementById("plEqToggle"); if (b) b.classList.toggle("on", o.style.display !== "none"); });
  wire("plListToggle", function () { var o = document.getElementById("plPlaylistBox"); if (!o) return; o.style.display = o.style.display === "none" ? "" : "none"; try { window.bait.settingsSet({ playerListOpen: o.style.display !== "none" }); } catch (e) {} var b = document.getElementById("plListToggle"); if (b) b.classList.toggle("on", o.style.display !== "none"); });
  wire("aimpSkinSel", function () { var v = document.getElementById("aimpSkinSel").value; aimpSkinApply(v, true); aimpSkinCards("aimpSkinSel", "aimpSkinCards2"); });
    let users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && x.name && x.css && /--pl-/.test(x.css));
  wire("aimpGear", aimpSettingsOpen);
  wire("aimpSettingsClose", aimpSettingsClose);
  wire("aimpSettingsOk", aimpSettingsOk);
  wire("aimpSettingsCancel", aimpSettingsClose);
  wire("aimpSettingsApply", aimpSettingsApplyLive);
  var sec = document.getElementById("aimpSections");
  if (sec) sec.onclick = function (ev) { var li = ev.target && (ev.target.closest ? ev.target.closest("li") : null); if (li) aimpSettingsSection(li.getAttribute("data-sec")); };
  wire("plModalOk", function () {}); wire("plModalCancel", function () { var m = document.getElementById("plModal"); if (m) m.classList.remove("on"); });
  wire("plConfirmYes", function () {}); wire("plConfirmNo", function () { var m = document.getElementById("plConfirm"); if (m) m.classList.remove("on"); });
  wire("plInfoClose", function () { var m = document.getElementById("plInfoModal"); if (m) m.classList.remove("on"); });
  // drop-зоны
  dropZone("musicPanel");
  dropZone("plPlaylistBox");
  // громкость
  var vol = document.getElementById("aimpVol") || document.getElementById("musicVol");
  if (vol && !vol.dataset.wired) { vol.dataset.wired = "1"; vol.oninput = function () { var v = Number(vol.value) / 100; if (typeof musicSetVolume === "function") musicSetVolume(v, false); document.getElementById("aimpVolVal").textContent = vol.value; try { window.bait.settingsSet({ musicVolume: v }); } catch (e) {} }; }
  // настройки: кнопки применённые значения при открытии
  var s0 = {}; try { window.bait.settingsGet().then(function (s) { if (s) aimpPlApplySettings(s); }); } catch (e) {}
  try { aimpPlApplySettings(s0); } catch (e) {}
  aimpPlTabsRender();
  aimpPlRender();
}
function wire(id, fn) { var el = document.getElementById(id); if (el && typeof fn === "function") { el.onclick = fn; el.dataset.wired2 = "1"; } }
function dropZone(id) { var z = document.getElementById(id); if (!z || z.dataset.dropWired) return; z.dataset.dropWired = "1"; z.addEventListener("dragover", function (ev) { ev.preventDefault(); z.classList.add("pl-dragover"); }); z.addEventListener("dragleave", function (ev) { ev.preventDefault(); z.classList.remove("pl-dragover"); }); z.addEventListener("drop", function (ev) { ev.preventDefault(); z.classList.remove("pl-dragover"); if (!ev.dataTransfer) return; var items = ev.dataTransfer.items || []; var files = ev.dataTransfer.files || []; var paths = []; if (items.length) { for (var i = 0; i < items.length; i++) { var f = items[i].getAsFile ? items[i].getAsFile() : null; if (f && window.bait && window.bait.filePathOf) { var p = window.bait.filePathOf(f); if (p) paths.push(p); } } } else { for (var k = 0; k < files.length; k++) { var p2 = window.bait && window.bait.filePathOf ? window.bait.filePathOf(files[k]) : null; if (p2) paths.push(p2); } } if (paths.length && window.bait && window.bait.musicAddPaths) window.bait.musicAddPaths(paths).then(function (r) { if (r && r.ok && r.paths && r.paths.length) aimpPlAddPaths(r.paths); }); }); }
// после старта трека обновить подсветку
var _aimpMusicPaintOrig = window.musicPaint;
if (_aimpMusicPaintOrig && typeof _aimpMusicPaintOrig === "function") {
  window.musicPaint = function () { try { _aimpMusicPaintOrig(); } catch (e) {} try { aimpPlRender(); } catch (e) {} };
} else if (typeof musicPaint !== "undefined" && typeof musicPaint === "function") {
  var _orig2 = musicPaint;
  window.musicPaint = function () { try { _orig2(); } catch (e) {} try { aimpPlRender(); } catch (e) {} };
}
try { aimpAppInit(); } catch (e) {}

// ---- AIMP-sync: состояние из settings (не localStorage), привязка к глобальным плейлистам ----
window.plActive = window.plActive !== undefined ? window.plActive : "";
window.plActive = window.plActive || "";
if (!window.playlists) window.playlists = [];
if (!window.localAll) window.localAll = (typeof localAll !== "undefined" && localAll) || [];
var settingsExtraTracks = (window.settingsExtraTracks) || [];
var settingsHiddenTracks = (window.settingsHiddenTracks) || [];
var aimpPlCounterOn = true, aimpPlNumbersOn = true, aimpPlDurationsOn = true, aimpPlClickPlay = true;
function aimpPlTracks2(baseFn) {
  return function () {
    var list = [];
    if (window.plActive === "" || window.plActive === plActive) {
      var hidden = {}; for (var i = 0; i < (window.settingsHiddenTracks || []).length; i++) hidden[String(window.settingsHiddenTracks[i])] = 1;
      var base = (typeof localAll !== "undefined" && localAll) || [];
      for (var j = 0; j < base.length; j++) { var bb = base[j]; if (bb && bb.path && !hidden[String(bb.path)]) list.push(bb); }
      for (var k = 0; k < (window.settingsExtraTracks || []).length; k++) { var t = window.settingsExtraTracks[k]; if (t && t.path && !hidden[String(t.path)]) list.push(t); }
    } else {
      var pls = window.playlists || [];
      var pl = null; for (var a = 0; a < pls.length; a++) if (pls[a] && pls[a].id === window.plActive) pl = pls[a];
      var trs = (pl && pl.tracks) || [];
      var byPath = new Map(); var src = (typeof localAll !== "undefined" && localAll) || (window.settingsExtraTracks || []); for (var m = 0; m < src.length; m++) if (src[m] && src[m].path) byPath.set(String(src[m].path), src[m]);
      for (var b = 0; b < trs.length; b++) { var pp = String(trs[b] || ""); var tt = byPath.get(pp); if (!tt) tt = { path: pp, title: pp.split(/[\\/]/).pop().replace(/\.[^.]+$/, ""), artist: "", source: "local" }; if (!tt.path) tt.path = pp; list.push(tt); }
    }
    return list;
  };
}
function aimpPlTracks() {
  var list = aimpPlTracks2(null)();
  var q = String(aimpPlSearchQ || "").toLowerCase().replace(/ё/g, "е").trim();
  var at = String(aimpPlAdv.title || "").toLowerCase().trim();
  var aa = String(aimpPlAdv.artist || "").toLowerCase().trim();
  var ab = String(aimpPlAdv.album || "").toLowerCase().trim();
  var out = [];
  for (var i = 0; i < list.length; i++) { var t = list[i]; if (!t) continue; var hay = [t.title, t.artist, t.album, t.path].map(function (x) { return String(x || "").toLowerCase().replace(/ё/g, "е"); }).join("\u0001"); if (q && hay.indexOf(q) < 0) continue; if (at && String(t.title || "").toLowerCase().indexOf(at) < 0) continue; if (aa && String(t.artist || "").toLowerCase().indexOf(aa) < 0) continue; if (ab && String(t.album || "").toLowerCase().indexOf(ab) < 0) continue; out.push(t); }
  if (aimpPlSortBy && aimpPlSortBy !== "default") out = aimpPlSort(out, aimpPlSortBy, aimpPlSortDir);
  return out;
}
function aimpPlSaveState() {
  try { var pls = window.playlists || []; window.bait && window.bait.settingsSet && window.bait.settingsSet({ playlists: pls, playlistActive: (window.plActive || ""), extraTracks: window.settingsExtraTracks || [], hiddenTracks: window.settingsHiddenTracks || [] }); } catch (e) {}
}
function aimpPlBase() { return aimpPlTracks2(null)(); }
function aimpPlRender() {
  var el = document.getElementById("plPlaylist"); if (!el) return;
  var list = aimpPlTracks();
  el.innerHTML = "";
  var cpl = window.musicCur && (window.musicCur.id || window.musicCur.path);
  var last = window.musicLastTrack && (window.musicLastTrack.id || window.musicLastTrack.path);
  var curKey = cpl ? String(cpl) : "", lastKey = last ? String(last) : "";
  var nums = aimpPlNumbersOn, durs = aimpPlDurationsOn;
  var sel = String(aimpPlSelPath || "");
  for (var i = 0; i < list.length; i++) { var t = list[i]; var row = document.createElement("div"); row.className = "pl-row"; row.dataset.path = String(t.path || ""); var key = t.id || t.path || ""; if (key && (curKey === String(key) || curKey === String(t.path))) row.classList.add("pl-current"); if (key && (lastKey === String(key) || lastKey === String(t.path))) row.classList.add("pl-last"); if (String(t.path || "") === sel) row.classList.add("pl-selected"); if (i % 2 === 1) row.classList.add("pl-odd"); if (nums) { var n = document.createElement("span"); n.className = "pl-num"; n.textContent = String(i + 1); row.appendChild(n); } var tt = document.createElement("span"); tt.className = "pl-title"; tt.textContent = (t.artist ? String(t.artist) + " - " : "") + String(t.title || t.path || "трек"); row.appendChild(tt); if (durs) { var d = document.createElement("span"); d.className = "pl-dur"; d.textContent = t.duration ? aimpFmtDur(Number(t.duration)) : ""; row.appendChild(d); } var p = String(t.path || ""); row.addEventListener("click", (function (path, idx) { return function () { aimpPlRowClick(path, idx); }; })(p, i)); el.appendChild(row); }
  aimpPlCounter(list.length);
  var pe = document.getElementById("plEmpty"); if (pe) pe.style.display = list.length ? "none" : "";
  var cur = el.querySelector(".pl-current"); if (cur && cur.scrollIntoView) try { cur.scrollIntoView({ block: "nearest" }); } catch (e) {}
}
function aimpPlCounter(n) {
  var c = document.getElementById("plCounter"); if (!c) return;
  var list = aimpPlTracks(); if (!aimpPlCounterOn) { c.textContent = ""; return; }
  var secs = 0; for (var i = 0; i < list.length; i++) if (list[i] && Number(list[i].duration)) secs += Number(list[i].duration);
  c.textContent = list.length + " треков - " + aimpFmtDur(Math.floor(secs));
}
function aimpPlRowClick(path, idx) {
  aimpPlSelPath = String(path || "");
  var list = aimpPlTracks(); var t = list[idx] || null; if (!t) { for (var i = 0; i < list.length; i++) if (String(list[i].path || "") === String(path)) { t = list[i]; idx = i; break; } }
  if (!t) { aimpPlRender(); return; }
  if (aimpPlClickPlay === false) { aimpPlRender(); return; }
  if (window.musicCur && String(window.musicCur.path || window.musicCur.id || "") === String(t.path || t.id || "")) {
    if (musicPlaying) { try { musicAudio.pause(); } catch (e) {} musicPlaying = false; } else { try { musicAudio.play(); } catch (e) {} musicPlaying = true; }
    aimpPlRender(); if (typeof musicPaint === "function") try { musicPaint(); } catch (e) {}
    return;
  }
  var av = aimpPlTracks();
  window.musicQueue = av.slice(); window.musicIdx = idx;
  if (typeof musicPlayTrack === "function") musicPlayTrack(t);
  aimpPlRender();
}
function aimpPlTabsRender() {
  var box = document.getElementById("plTabs"); if (!box) return;
  box.innerHTML = "";
  var my = document.createElement("div"); my.className = "pl-tab" + (window.plActive === "" ? " on" : ""); my.dataset.pl = ""; my.textContent = "Моя папка"; my.onclick = function () { window.plActive = ""; window.plActive = ""; aimpPlSaveState(); aimpPlRender(); aimpPlTabsRender(); }; box.appendChild(my);
  var pls = window.playlists || [];
  for (var i = 0; i < pls.length; i++) { (function (pl) { if (!pl) return; var t = document.createElement("div"); t.className = "pl-tab" + (window.plActive === pl.id ? " on" : ""); t.dataset.pl = pl.id; var lab = document.createElement("span"); lab.textContent = pl.name || "плейлист"; t.appendChild(lab); var x = document.createElement("span"); x.className = "pl-tab-del"; x.textContent = "x"; x.title = "удалить плейлист"; x.onclick = function (ev) { ev.stopPropagation(); if (typeof aimpPlAskDelete === "function") aimpPlAskDelete(pl.id); }; t.ondblclick = function () { if (typeof aimpPlRename === "function") aimpPlRename(pl.id); }; t.onclick = function () { window.plActive = pl.id; window.plActive = pl.id; aimpPlSaveState(); aimpPlRender(); aimpPlTabsRender(); }; box.appendChild(t); })(pls[i]); }
  var plus = document.createElement("button"); plus.id = "plTabNew"; plus.type = "button"; plus.className = "aimp-ctrl"; plus.textContent = "+"; plus.title = "новый плейлист"; plus.onclick = function () { if (typeof aimpPlNew === "function") aimpPlNew(); }; box.appendChild(plus);
}
function aimpPlNew(name) { if (typeof name === "undefined") { if (typeof aimpPlModal === "function") aimpPlModal("Новый плейлист", "", function (v) { if (!v) return; aimpPlNew(v); }); return; } var pls = window.playlists || []; var rec = { id: aimpPlIdNew(), name: String(name || "Плейлист"), tracks: [] }; pls.push(rec); window.playlists = pls; window.plActive = rec.id; window.plActive = rec.id; aimpPlSaveState(); aimpPlTabsRender(); aimpPlRender(); }
function aimpPlRename(id) { var pls = window.playlists || []; var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === id) pl = pls[i]; if (!pl) return; if (typeof aimpPlModal === "function") aimpPlModal("Переименовать", pl.name || "", function (v) { if (!v) return; pl.name = String(v || "Плейлист"); aimpPlSaveState(); aimpPlTabsRender(); }); }
function aimpPlDup(id) { var pls = window.playlists || []; var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === id) pl = pls[i]; if (!pl) return; var rec = { id: aimpPlIdNew(), name: (pl.name || "Плейлист") + " (копия)", tracks: (pl.tracks || []).slice() }; pls.push(rec); window.playlists = pls; aimpPlSaveState(); aimpPlTabsRender(); }
function aimpPlAskDelete(id) { var pls = window.playlists || []; var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === id) pl = pls[i]; var msg = pl ? "Удалить плейлист «" + (pl.name || id) + "»?" : "Удалить плейлист?"; if (typeof aimpPlConfirm === "function") aimpPlConfirm(msg, function (yes) { if (!yes) return; var rest = pls.filter(function (x) { return !x || x.id !== id; }); window.playlists = rest; if (window.plActive === id) { window.plActive = ""; window.plActive = ""; } aimpPlSaveState(); if (typeof aimpPlTabsRender === "function") aimpPlTabsRender(); if (typeof aimpPlRender === "function") aimpPlRender(); }); }
function aimpPlModal(title, val, cb) { var m = document.getElementById("plModal"); var inp = document.getElementById("plModalInput"); if (!m) { if (cb) cb(val); return; } if (inp) inp.value = val || ""; var ok = document.getElementById("plModalOk"); if (ok) ok.onclick = function () { var v = inp ? inp.value : ""; m.classList.remove("on"); if (cb) cb(v); }; var c = document.getElementById("plModalCancel"); if (c) c.onclick = function () { m.classList.remove("on"); if (cb) cb(null); }; var cl = document.getElementById("plModalClose"); if (cl) cl.onclick = function () { m.classList.remove("on"); if (cb) cb(null); }; m.classList.add("on"); if (inp) try { inp.focus(); } catch (e) {} }
function aimpPlConfirm(text, cb) { var m = document.getElementById("plConfirm"); var t = document.getElementById("plConfirmText"); if (t) t.textContent = text || ""; var y = document.getElementById("plConfirmYes"); if (y) y.onclick = function () { m.classList.remove("on"); if (cb) cb(true); }; var n = document.getElementById("plConfirmNo"); if (n) n.onclick = function () { m.classList.remove("on"); if (cb) cb(false); }; var cc = document.getElementById("plConfirmClose"); if (cc) cc.onclick = function () { m.classList.remove("on"); if (cb) cb(false); }; m.classList.add("on"); }
function aimpPlInfo(text) { var m = document.getElementById("plInfoModal"); if (!m) return; var t = document.getElementById("plInfoText"); if (t) t.textContent = text || ""; var c = document.getElementById("plInfoClose"); if (c) c.onclick = function () { m.classList.remove("on"); }; var c2 = document.getElementById("plInfoClose2"); if (c2) c2.onclick = function () { m.classList.remove("on"); }; m.classList.add("on"); }
function aimpPlApplySettings(s) {
  s = s || {};
  aimpPlNumbersOn = s.plNumbers !== false; aimpPlDurationsOn = s.plDurations !== false; aimpPlCounterOn = s.plCounter !== false; aimpPlClickPlay = s.plClickPlay !== false;
  window.settingsExtraTracks = Array.isArray(s.extraTracks) ? s.extraTracks : (window.settingsExtraTracks || []);
  window.settingsHiddenTracks = Array.isArray(s.hiddenTracks) ? s.hiddenTracks : [];
  var q = function (id) { return document.getElementById(id); };
  var eq = q("plEqBox"); if (eq) eq.style.display = (s.playerEqOpen ? "" : "none");
  var pb = q("plPlaylistBox"); if (pb) pb.style.display = (s.playerListOpen === false ? "none" : "");
  var qb = q("plEqToggle"); if (qb) qb.classList.toggle("on", !!s.playerEqOpen);
  var lb = q("plListToggle"); if (lb) lb.classList.toggle("on", s.playerListOpen !== false);
  var n1 = q("plNumbersChk"); if (n1) n1.checked = aimpPlNumbersOn;
  var n2 = q("plDurationsChk"); if (n2) n2.checked = aimpPlDurationsOn;
  var n3 = q("plCounterChk"); if (n3) n3.checked = aimpPlCounterOn;
  var n4 = q("plClickPlayChk"); if (n4) n4.checked = aimpPlClickPlay;
  var n5 = q("plRememberLastChk"); if (n5) n5.checked = !!s.plRememberLast;
  var sr = q("plSortBySel"); if (sr) sr.value = s.plSortBy || "default";
  var sd = q("plSortDirSel"); if (sd) sd.value = s.plSortDir || "asc";
  var sv = q("setMusicVolume"); if (sv) sv.value = Number(s.musicVolume) * 100 || 80;
  if (Number(s.musicVolume) != null && typeof musicSetVolume === "function") try { musicSetVolume(Number(s.musicVolume), false); } catch (e) {}
}
function aimpSettingsOpen() {
  var m = document.getElementById("aimpSettings"); if (!m) return;
  if (window.bait && window.bait.settingsGet) { window.bait.settingsGet().then(function (s) { if (s) aimpPlApplySettings(s); }).catch(function () {}); }
  m.classList.add("on");
}
function aimpSettingsClose() { var m = document.getElementById("aimpSettings"); if (m) m.classList.remove("on"); }
function aimpSettingsCollect() {
  var s = {};
  var q = function (id) { var e = document.getElementById(id); return e ? e.value : undefined; };
  var c = function (id) { var e = document.getElementById(id); return e ? e.checked : undefined; };
  s.plNumbers = c("plNumbersChk"); s.plDurations = c("plDurationsChk"); s.plCounter = c("plCounterChk"); s.plClickPlay = c("plClickPlayChk"); s.plRememberLast = c("plRememberLastChk");
  s.playerEqOpen = c("playerEqOpenChk"); s.playerListOpen = c("playerListOpenChk");
  var sv = q("plSortBySel"); if (sv !== undefined) s.plSortBy = sv;
  var sd = q("plSortDirSel"); if (sd !== undefined) s.plSortDir = sd;
  var mv = q("setMusicVolume"); if (mv !== undefined) s.musicVolume = Number(mv) / 100;
  return s;
}
function aimpSettingsApply() {
  var s = aimpSettingsCollect();
  try { window.bait && window.bait.settingsSet && window.bait.settingsSet(Object.assign({ playlists: window.playlists || [], playlistActive: window.plActive || "", extraTracks: window.settingsExtraTracks || [], hiddenTracks: window.settingsHiddenTracks || [] }, s)); } catch (e) {}
  aimpPlApplySettings(s);
  if (typeof aimpToastMsg === "function") aimpToastMsg("Настройки применены", 1800);
  if (window.musicSkin && window.bait) { try { window.bait.settingsSet({ musicSkin: window.musicSkin }); } catch (e) {} }
}
function aimpSettingsOk() { aimpSettingsApply(); aimpSettingsClose(); }
function aimpPlSkinApply(name, save) { if (!name) return; var rules = (typeof AIMP_SKINS !== "undefined" && AIMP_SKINS[name]) ? AIMP_SKINS[name].css : ""; var el = document.getElementById("musicSkinStyle"); if (!el) return; el.textContent = rules ? ("#musicPanel{" + rules + "}") : ""; window.musicSkin = name; try { window.bait && window.bait.settingsSet && window.bait.settingsSet({ musicSkin: name }); } catch (e) {} }
function aimpPlSkinList() { var sel = document.getElementById("aimpSkinSel"); if (!sel) return; sel.innerHTML = ""; var k; for (k in AIMP_SKINS) { if (!AIMP_SKINS[k]) continue; var o = document.createElement("option"); o.value = k; o.textContent = AIMP_SKINS[k].name || k; sel.appendChild(o); } try { var sk = window.musicSkin || ""; if (sk) sel.value = sk; } catch (e) {} }
// конец трека: 3 режима
function aimpOnEnded() {
  try { if (musicAudio && musicRepeat === 2 && musicCur) { musicAudio.currentTime = 0; var pp = musicAudio.play(); if (pp && pp.catch) pp.catch(function () {}); musicPlaying = true; return; } } catch (e) {}
  var q = window.musicQueue && Array.isArray(window.musicQueue) ? window.musicQueue : [];
  if (musicRepeat === 1) { var st = musicIdx + 1; if (st >= q.length) { musicIdx = 0; } else { musicIdx = st; } if (typeof musicStep === "function") musicStep(-0 === 0 ? (q.length ? 0 : 0) : 0); if (q.length && q[musicIdx]) { if (typeof musicPlayTrack === "function") musicPlayTrack(q[musicIdx]); } else musicStep(1); return; }
  if (musicShuffle && q.length > 1) { var n = Math.floor(Math.random() * q.length); if (n === musicIdx) n = (n + 1) % q.length; musicIdx = n; if (q[n] && typeof musicPlayTrack === "function") { musicPlayTrack(q[n]); return; } }
  if (q.length && musicIdx + 1 < q.length) { if (typeof musicStep === "function") musicStep(1); }
  else { musicPlaying = false; try { musicAudio && musicAudio.pause && musicAudio.pause(); } catch (e) {} if (typeof musicPaint === "function") try { musicPaint(); } catch (e) {} }
  if (typeof aimpPlRender === "function") try { aimpPlRender(); } catch (e) {}
}
function aimpPlayToggle() {
  if (musicPlaying) { try { musicAudio.pause(); } catch (e) {} musicPlaying = false; if (typeof musicPaint === "function") musicPaint(); if (typeof aimpPlRender === "function") aimpPlRender(); return; }
  if (musicAudio && musicCur && musicAudio.src && !musicAudio.ended && musicAudio.currentTime >= 0) { try { musicAudio.play(); } catch (e) {} musicPlaying = true; if (typeof musicPaint === "function") musicPaint(); return; }
  if (musicAudio && musicCur && musicAudio.ended) { try { musicAudio.currentTime = 0; musicAudio.play(); } catch (e) {} musicPlaying = true; if (typeof musicPaint === "function") musicPaint(); if (typeof aimpPlRender === "function") aimpPlRender(); return; }
  var list = (typeof aimpPlTracks === "function" ? aimpPlTracks() : []);
  if (list.length) { window.musicQueue = list.slice(); musicIdx = 0; if (typeof musicPlayTrack === "function") musicPlayTrack(list[0]); }
  else { var s = document.getElementById("musicSearch") || document.getElementById("plSearch"); if (s) s.focus(); }
}
function aimpPlAddPaths(paths) {
  return new Promise(function (resolve) {
    if (!window.bait || !window.bait.musicAddPaths) return resolve(0);
    window.bait.musicAddPaths(paths).then(function (r) {
      var tracks = (r && r.tracks && r.tracks.length) ? r.tracks : ((r && r.paths && r.paths.length) ? r.paths.map(function (x) { return { path: String(x || "") }; }) : []);
      for (var i = 0; i < tracks.length; i++) { var tr = tracks[i]; if (tr && tr.path) window.aimpTrackCache[String(tr.path)] = tr; }
      var added = 0;
      if (window.plActive === "" || window.plActive === plActive) {
        var hidden = {}; for (var h = 0; h < (window.settingsHiddenTracks || []).length; h++) hidden[String(window.settingsHiddenTracks[h])] = 1;
        var exSet = {}; var ex = window.settingsExtraTracks || []; for (var e = 0; e < ex.length; e++) if (ex[e] && ex[e].path) exSet[String(ex[e].path)] = 1;
        for (var k = 0; k < tracks.length; k++) { var p = String(tracks[k].path || ""); if (!p || hidden[p] || exSet[p]) continue; ex.push(tracks[k]); exSet[p] = 1; added++; }
        window.settingsExtraTracks = ex;
      } else {
        var pls = window.playlists || []; var pl = null; for (var a = 0; a < pls.length; a++) if (pls[a] && pls[a].id === window.plActive) pl = pls[a];
        if (pl) { var pset = {}; for (var b = 0; b < (pl.tracks || []).length; b++) pset[String(pl.tracks[b])] = 1; for (var c = 0; c < tracks.length; c++) { var pp = String(tracks[c].path || ""); if (!pp || pset[pp]) continue; pl.tracks.push(pp); pset[pp] = 1; added++; } }
      }
      aimpPlSaveState(); if (typeof aimpPlRender === "function") aimpPlRender(); if (typeof aimpPlTabsRender === "function") aimpPlTabsRender();
      if (typeof aimpToastMsg === "function") aimpToastMsg("Добавлено " + added + " треков", 2200);
      resolve(added);
    }).catch(function () { resolve(0); });
  });
}
function aimpPlRemoveSel() { var path = String(aimpPlSelPath || ""); if (!path) { if (typeof aimpToastMsg === "function") aimpToastMsg("выберите трек в списке", 1800); return; } if (window.plActive === "" || window.plActive === plActive) { var hs = window.settingsHiddenTracks || []; if (hs.indexOf(path) < 0) hs.push(path); window.settingsHiddenTracks = hs; window.settingsExtraTracks = (window.settingsExtraTracks || []).filter(function (x) { return !x || String(x.path || x) !== path; }); } else { var pls = window.playlists || []; var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === window.plActive) pl = pls[i]; if (pl) pl.tracks = (pl.tracks || []).filter(function (p) { return String(p) !== path; }); } aimpPlSelPath = ""; aimpPlSaveState(); if (typeof aimpPlRender === "function") aimpPlRender(); }
function aimpPlClear() { if (typeof aimpPlConfirm === "function") aimpPlConfirm("Очистить плейлист?", function (yes) { if (!yes) return; if (window.plActive === "" || window.plActive === plActive) { var ex = window.settingsExtraTracks || []; var hs = window.settingsHiddenTracks || []; for (var i = 0; i < ex.length; i++) if (ex[i] && String(ex[i].path || ex[i])) hs.push(String(ex[i].path || ex[i])); window.settingsHiddenTracks = hs; window.settingsExtraTracks = []; } else { var pls = window.playlists || []; var pl = null; for (var i = 0; i < pls.length; i++) if (pls[i] && pls[i].id === window.plActive) pl = pls[i]; if (pl) pl.tracks = []; } aimpPlSaveState(); if (typeof aimpPlRender === "function") aimpPlRender(); }); }
window.musicRenderLocal = function () { try { if (typeof aimpPlRender === "function") aimpPlRender(); } catch (e) {} };
window.musicFindLocal = function (force) { if (typeof _musicFindLocalOrig === "function") try { _musicFindLocalOrig(force); } catch (e) {} try { if (typeof aimpPlTabsRender === "function") aimpPlTabsRender(); if (typeof aimpPlRender === "function") aimpPlRender(); } catch (e) {} };
var _musicFindLocalOrig = typeof musicFindLocal === "function" ? musicFindLocal : function () {};
window.musicPaint = function () {
  try {
    var shown = musicCur || (musicLastTrack || null);
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v || ""; };
    set("aimpTitle", shown ? (shown.title || "трек") : "трек не выбран");
    set("aimpArtist", shown ? (shown.artist || "") : "");
    set("aimpFmt", shown ? (shown.format || "MP3 44 кГц ~192 кбит/с Stereo") : "MP3 44 кГц ~192 кбит/с Stereo");
    set("aimpStatus", musicPlaying ? "играет" : (musicAudio && musicAudio.paused && musicCur ? "пауза" : "стоп"));
    var pb = document.getElementById("aimpPlay"); if (pb) pb.textContent = musicPlaying ? "\u23F8" : "\u25B6";
    try { aimpPlRender(); } catch (e) {}
  } catch (e) {}
};
// настройки: секции + делегат навигации
(function () {
  document.addEventListener("click", function (ev) { var li = ev.target && (ev.target.closest ? ev.target.closest("li[data-sec]") : null); if (!li) return; var sec = li.getAttribute("data-sec"); if (!sec) return; var box = document.getElementById("aimpSecContent"); if (!box) return; var divs = box.querySelectorAll(".aimp-sec"); for (var i = 0; i < divs.length; i++) divs[i].classList.remove("on"); var target = box.querySelector(".aimp-sec[data-sec-tag='" + sec + "']"); if (!target) target = document.getElementById(sec === "player" ? "aimpSecPlayer" : "aimpSecPlaylist"); if (target) target.classList.add("on"); });
})();
if (!document.getElementById("aimpSecPlayer")) { var secBox = document.getElementById("aimpSecContent"); }
// стартовая синхронизация настроек + отрисовка
(function () { if (window.__aimpBooted) return; window.__aimpBooted = true; if (!window.bait || !window.bait.settingsGet) return; window.bait.settingsGet().then(function (s) { if (!s) return; try { if (Array.isArray(s.playlists) && s.playlists.length) window.playlists = s.playlists; if (typeof s.playlistActive === "string") { window.plActive = s.playlistActive; window.plActive = s.playlistActive; } window.settingsExtraTracks = Array.isArray(s.extraTracks) ? s.extraTracks : (window.settingsExtraTracks || []); window.settingsHiddenTracks = Array.isArray(s.hiddenTracks) ? s.hiddenTracks : []; } catch (e) {} try { if (typeof aimpPlApplySettings === "function") aimpPlApplySettings(s); if (typeof aimpPlTabsRender === "function") aimpPlTabsRender(); if (typeof aimpPlRender === "function") aimpPlRender(); if (typeof aimpPlSkinList === "function") aimpPlSkinList(); } catch (e) {} }).catch(function () {}); })();
// регистрация обработчиков (null-safe)
function aimpWire2(id, fn) { var el = document.getElementById(id); if (el && typeof fn === "function") { el.onclick = fn; el.dataset.wired3 = "1"; } }
aimpWire2("plAddBtn", function () { if (typeof plMenuShow === "function") plMenuShow(document.getElementById("plAddBtn"), [{ label: "Добавить файлы...", fn: function () { if (window.bait && window.bait.musicAddFiles) window.bait.musicAddFiles().then(function (r) { var p = (r && r.paths) || []; if (p.length && typeof aimpPlAddPaths === "function") aimpPlAddPaths(p); }).catch(function () {}); } }, { label: "Добавить папку...", fn: function () { if (window.bait && window.bait.musicAddFolder) window.bait.musicAddFolder().then(function (r) { var p = (r && r.paths) || []; if (p.length && typeof aimpPlAddPaths === "function") aimpPlAddPaths(p); }).catch(function () {}); } }, { label: "Добавить все из папки музыки", fn: function () { var all = (typeof localAll !== "undefined" && localAll) || []; if (!all.length) { if (typeof aimpToastMsg === "function") aimpToastMsg("папка музыки пуста", 2000); return; } var paths = all.filter(function (x) { return x && x.path; }).map(function (x) { return String(x.path); }); if (paths.length && typeof aimpPlAddPaths === "function") aimpPlAddPaths(paths); } }]); });
aimpWire2("plMinusBtn", function () { if (typeof plMenuShow === "function") plMenuShow(document.getElementById("plMinusBtn"), [{ label: "Удалить выбранный трек", fn: function () { if (typeof aimpPlRemoveSel === "function") aimpPlRemoveSel(); } }, { label: "Очистить плейлист", fn: function () { if (typeof aimpPlClear === "function") aimpPlClear(); } }]); });
aimpWire2("plMoreBtn", function () { if (typeof plMenuShow === "function") plMenuShow(document.getElementById("plMoreBtn"), [{ label: "Информация о плейлисте", fn: function () { var list = (typeof aimpPlTracks === "function" && aimpPlTracks()) || []; if (typeof aimpPlInfo === "function") aimpPlInfo("Плейлист: " + (window.plActive === "" ? "Моя папка" : "плейлист") + "\nТреков: " + list.length + "\nДлительность: " + (typeof aimpFmtDur === "function" ? aimpFmtDur(list.reduce(function (a, t) { return a + (Number(t && t.duration) || 0); }, 0)) : "")); } }, { label: "Свойства трека", fn: function () { var p = aimpPlSelPath || (window.musicCur && window.musicCur.path); if (!p) { if (typeof aimpPlInfo === "function") aimpPlInfo("Нет выбранного трека"); return; } var t = window.aimpTrackCache[p] || {}; if (typeof aimpPlInfo === "function") aimpPlInfo("Трек: " + (t.title || p) + "\nИсполнитель: " + (t.artist || "-") + "\nАльбом: " + (t.album || "-") + "\nДлительность: " + (t.duration ? (typeof aimpFmtDur === "function" ? aimpFmtDur(Number(t.duration)) : t.duration) : "-") + "\nПуть: " + p); } }, { label: "Экспорт плейлиста (.m3u)", fn: function () { var list = (typeof aimpPlTracks === "function" && aimpPlTracks()) || []; var lines = ["#EXTM3U"]; for (var i = 0; i < list.length; i++) { var tt = list[i]; lines.push("#EXTINF:" + (Number(tt.duration) || 0) + "," + (tt.artist ? tt.artist + " - " : "") + (tt.title || tt.path || "трек")); lines.push(String(tt.path || tt.url || "")); } if (window.bait && window.bait.musicM3uExport) window.bait.musicM3uExport(((window.plActive === "" ? "Моя папка" : "playlist") + ".m3u"), lines.join("\n")); else if (typeof aimpToastMsg === "function") aimpToastMsg("IPC экспорта недоступен", 2000); } }, { label: "Импорт плейлиста (.m3u)", fn: function () { if (window.bait && window.bait.musicM3uImport) window.bait.musicM3uImport().then(function (r) { var paths = (r && r.paths) || []; if (paths.length && typeof aimpPlAddPaths === "function") aimpPlAddPaths(paths); else if (typeof aimpToastMsg === "function") aimpToastMsg("пусто", 1800); }).catch(function () { if (typeof aimpToastMsg === "function") aimpToastMsg("ошибка импорта", 2000); }); else if (typeof aimpToastMsg === "function") aimpToastMsg("IPC импорта недоступен", 2000); } }]); });
aimpWire2("plSortBtn", function () { if (typeof plMenuShow === "function") plMenuShow(document.getElementById("plSortBtn"), [{ label: "По умолчанию", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort("default", aimpPlSortDir); } }, { label: "По названию", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort("title", aimpPlSortDir); } }, { label: "По исполнителю", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort("artist", aimpPlSortDir); } }, { label: "По длительности", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort("duration", aimpPlSortDir); } }, { label: "По пути", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort("path", aimpPlSortDir); } }, { label: "Направление: по возрастанию", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort(aimpPlSortBy, "asc"); } }, { label: "Направление: по убыванию", fn: function () { if (typeof aimpPlApplySort === "function") aimpPlApplySort(aimpPlSortBy, "desc"); } }]); });
aimpWire2("plLupaBtn", function () { var a = document.getElementById("plAdvSearch"); if (a) a.style.display = a.style.display === "none" ? "" : "none"; });
aimpWire2("advSearchGo", function () { aimpPlAdv.title = valAimp("advTitle"); aimpPlAdv.artist = valAimp("advArtist"); aimpPlAdv.album = valAimp("advAlbum"); if (typeof aimpPlRender === "function") aimpPlRender(); });
aimpWire2("advSearchReset", function () { ["advTitle", "advArtist", "advAlbum"].forEach(function (id) { var e = document.getElementById(id); if (e) e.value = ""; }); aimpPlAdv = { title: "", artist: "", album: "" }; if (typeof aimpPlRender === "function") aimpPlRender(); });
function valAimp(id) { var e = document.getElementById(id); return e ? e.value : ""; }
aimpWire2("plFileBtn", function () { if (typeof plMenuShow === "function") plMenuShow(document.getElementById("plFileBtn"), [{ label: "Новый плейлист", fn: function () { if (typeof aimpPlNew === "function") aimpPlNew(); } }, { label: "Переименовать...", fn: function () { if (window.plActive && typeof aimpPlRename === "function") aimpPlRename(window.plActive); else if (typeof aimpToastMsg === "function") aimpToastMsg("выберите плейлист", 1800); } }, { label: "Дублировать", fn: function () { if (window.plActive && typeof aimpPlDup === "function") aimpPlDup(window.plActive); else if (typeof aimpToastMsg === "function") aimpToastMsg("выберите плейлист", 1800); } }, { label: "Удалить плейлист", fn: function () { if (window.plActive && typeof aimpPlAskDelete === "function") aimpPlAskDelete(window.plActive); else if (typeof aimpToastMsg === "function") aimpToastMsg("выберите плейлист", 1800); } }, { label: "Моя папка", fn: function () { window.plActive = ""; window.plActive = ""; aimpPlSaveState(); if (typeof aimpPlTabsRender === "function") aimpPlTabsRender(); if (typeof aimpPlRender === "function") aimpPlRender(); } }]); });
aimpWire2("aimpGear", function () { if (typeof aimpSettingsOpen === "function") aimpSettingsOpen(); });
    let users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && x.name && x.css && /--pl-/.test(x.css));
aimpWire2("aimpSkinPick2", function () { var el = document.getElementById("aimpSkinPick"); if (el && typeof el.onclick === "function") el.onclick(); else { var fn = document.getElementById("aimpSkinPick"); if (fn) fn.click(); } });
aimpWire2("aimpSkinSel", function () { var v = document.getElementById("aimpSkinSel"); if (!v) return; if (typeof aimpPlSkinApply === "function") aimpPlSkinApply(v.value, true); });
aimpWire2("aimpPlay", aimpPlayToggle);
aimpWire2("musicPlay", aimpPlayToggle);
aimpWire2("miniPlay", aimpPlayToggle);
aimpWire2("aimpSettingsOk", function () { if (typeof aimpSettingsOk === "function") aimpSettingsOk(); });
aimpWire2("aimpSettingsApply", function () { if (typeof aimpSettingsApply === "function") aimpSettingsApply(); });
aimpWire2("aimpSettingsCancel", function () { if (typeof aimpSettingsClose === "function") aimpSettingsClose(); });
aimpWire2("aimpSettingsClose", function () { if (typeof aimpSettingsClose === "function") aimpSettingsClose(); });
aimpWire2("plModalOk", function () { var ok2 = document.getElementById("plModalOk"); if (ok2 && typeof ok2.onclick === "function") ok2.onclick(); });
aimpWire2("plConfirmYes", function () { var y = document.getElementById("plConfirmYes"); if (y && typeof y.onclick === "function") y.onclick(); });
aimpWire2("plEqToggle", function () { var o = document.getElementById("plEqBox"); if (!o) return; o.style.display = o.style.display === "none" ? "" : "none"; try { window.bait && window.bait.settingsSet({ playerEqOpen: o.style.display !== "none" }); } catch (e) {} var b = document.getElementById("plEqToggle"); if (b) b.classList.toggle("on", o.style.display !== "none"); });
aimpWire2("plListToggle", function () { var o = document.getElementById("plPlaylistBox"); if (!o) return; o.style.display = o.style.display === "none" ? "" : "none"; try { window.bait && window.bait.settingsSet({ playerListOpen: o.style.display !== "none" }); } catch (e) {} var b = document.getElementById("plListToggle"); if (b) b.classList.toggle("on", o.style.display !== "none"); });
// drop-зоны (после отрисовки DOM)
(function () { ["musicPanel", "plPlaylistBox"].forEach(function (id) { var z = document.getElementById(id); if (!z || z.dataset.dropOk) return; z.dataset.dropOk = "1"; z.addEventListener("dragover", function (e) { e.preventDefault(); z.classList.add("pl-dragover"); }); z.addEventListener("dragleave", function (e) { e.preventDefault(); z.classList.remove("pl-dragover"); }); z.addEventListener("drop", function (e) { e.preventDefault(); z.classList.remove("pl-dragover"); if (!e.dataTransfer) return; var paths = []; var items = e.dataTransfer.items || [], files = e.dataTransfer.files || []; if (items.length) { for (var i = 0; i < items.length; i++) { var f = items[i].getAsFile ? items[i].getAsFile() : null; if (f && window.bait && window.bait.filePathOf) { var p = window.bait.filePathOf(f); if (p) paths.push(p); } } } else { for (var k = 0; k < files.length; k++) { var p2 = window.bait && window.bait.filePathOf ? window.bait.filePathOf(files[k]) : null; if (p2) paths.push(p2); } } if (paths.length) { if (window.bait && window.bait.musicAddPaths) window.bait.musicAddPaths(paths).then(function (r) { if (r && r.ok && r.paths && r.paths.length && typeof aimpPlAddPaths === "function") aimpPlAddPaths(r.paths); }).catch(function () {}); } }); }); })();
// первоначальная отрисовка после DOM
try { if (typeof aimpPlTabsRender === "function") aimpPlTabsRender(); if (typeof aimpPlRender === "function") aimpPlRender(); if (typeof aimpPlSkinList === "function") aimpPlSkinList(); } catch (e) {}