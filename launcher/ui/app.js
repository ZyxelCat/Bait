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
    el.innerHTML = sp.data ? buildWeatherCardHtml(sp.data) : mdRender(fixNewsMarkdown(sp.text));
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
const WCLOUD_D = "M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z";
// настоящее облако (силуэт из Material Icons) вместо прямоугольника; dx/dy/sc - сдвиг и размер
function wCloud(dx, dy, sc, fill, stroke) {
  const sw = (1.5 / sc).toFixed(2);
  return '<path transform="translate(' + dx + " " + dy + ") scale(" + sc + ')" d="' + WCLOUD_D + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + sw + '" stroke-linejoin="round"/>';
}

const WSVG = {
  sun: '<circle cx="22" cy="22" r="11" fill="#f7c948" stroke="#e8a81a" stroke-width="1.5"/><g stroke="#f4d47a" stroke-width="1.7" stroke-linecap="round"><line x1="22" y1="2" x2="22" y2="10"/><line x1="22" y1="34" x2="22" y2="42"/><line x1="2" y1="22" x2="10" y2="22"/><line x1="34" y1="22" x2="42" y2="22"/><line x1="9" y1="9" x2="14.6" y2="14.6"/><line x1="29.4" y1="9" x2="35.4" y2="14.6"/><line x1="9" y1="35" x2="14.6" y2="29.4"/><line x1="35.4" y1="35" x2="29.8" y2="29.4"/></g>',
  cloudSun: '<circle cx="30" cy="13" r="7" fill="#f7c948" stroke="#e8a81a" stroke-width="1.3"/><g stroke="#f4d47a" stroke-width="1.6" stroke-linecap="round"><line x1="30" y1="3" x2="30" y2="7"/><line x1="39" y1="7" x2="42" y2="4"/><line x1="41" y1="13" x2="43" y2="13"/></g>' + wCloud(-1, 10, 1.55, "#d8e2ee", "#8ea1b5"),
  cloud: wCloud(1, 3, 1.75, "#d3deea", "#8ea1b5"),
  fog: wCloud(2, 0, 1.6, "#cfd9e6", "#92a2b2") + '<g stroke="#94a9bd" stroke-width="2" stroke-linecap="round"><line x1="7" y1="36" x2="37" y2="36"/><line x1="11" y1="41" x2="33" y2="41"/></g>',
  drizzle: wCloud(2, 0, 1.65, "#cfd9e6", "#92a2b2") + '<g stroke="#7fb6e8" stroke-width="1.7" stroke-linecap="round"><line x1="14" y1="36" x2="13" y2="40"/><line x1="22" y1="37" x2="21" y2="42"/><line x1="30" y1="36" x2="29" y2="40"/></g>',
  rain: wCloud(2, 0, 1.65, "#c2d3e3", "#8aa0b5") + '<g stroke="#6fb0e8" stroke-width="1.9" stroke-linecap="round"><line x1="15" y1="35" x2="12" y2="42"/><line x1="23" y1="36" x2="20" y2="43"/><line x1="31" y1="35" x2="28" y2="42"/></g>',
  snow: wCloud(2, 0, 1.65, "#cfd9e6", "#92a2b2") + '<g fill="#ffffff" stroke="#a9c6e0" stroke-width="1.2"><circle cx="14" cy="38" r="2.6"/><circle cx="22" cy="40" r="2.6"/><circle cx="30" cy="38" r="2.6"/></g>',
  snowRain: wCloud(2, 0, 1.65, "#c2d3e3", "#8aa0b5") + '<g stroke="#6fb0e8" stroke-width="1.8" stroke-linecap="round"><line x1="14" y1="36" x2="12" y2="42"/><line x1="30" y1="36" x2="28" y2="42"/></g><circle cx="22" cy="39" r="2.5" fill="#ffffff" stroke="#a9c6e0" stroke-width="1.2"/>',
  storm: wCloud(2, -2, 1.65, "#a9bccf", "#7f93a8") + '<polygon points="23 29 15 39 20.5 39 19 43 29 32 22.5 32 26 29" fill="#f7c948" stroke="#e0a81f" stroke-width="1.2" stroke-linejoin="round"/>',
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
  // шапка по центру: иконка, температура, город и описание (например «ледяной дождь»)
  const top =
    '<div class="wtop"><div class="wicon">' + icon + '</div><div class="wtemp">' + esc(String(t)) + '</div><div class="wcity"><div class="wname">' + esc(wo.city) + "</div>" + (cur.desc ? '<div class="wdesc">' + esc(String(cur.desc)) + "</div>" : "") + "</div></div>";
  const left = [];
  if (cur.feels != null) left.push('<div class="wrow">' + wSvg(WSVG.thermo, false) + '<span>Ощущается как ' + Math.round(Number(cur.feels)) + "\u00b0</span></div>");
  if (cur.wind_ms != null) {
    const g = cur.gusts_ms != null && Number(cur.gusts_ms) > Number(cur.wind_ms) + 1 ? " (порывы " + Math.round(Number(cur.gusts_ms)) + ")" : "";
    left.push('<div class="wrow">' + wSvg(WSVG.wind, false) + '<span>Ветер ' + Math.round(Number(cur.wind_ms)) + " м/с" + g + "</span></div>");
  }
  if (cur.humidity != null) left.push('<div class="wrow">' + wSvg(WSVG.drop, false) + '<span>Влажность ' + Math.round(Number(cur.humidity)) + "%</span></div>");
  if (cur.pressure_mm != null) left.push('<div class="wrow">' + wSvg(WSVG.gauge, false) + '<span>Давление ' + Math.round(Number(cur.pressure_mm)) + " мм рт.ст. " + (cur.pressure_note ? "(" + esc(String(cur.pressure_note)) + ")" : "") + "</span></div>");
  const precip = wo.precip || {};
  if (precip.text && (precip.active || (precip.prob != null && Number(precip.prob) > 0))) left.push('<div class="wrow">' + wSvg(WSVG.drop, false) + '<span>' + esc(String(precip.text)) + (precip.prob != null ? " (" + Math.round(Number(precip.prob)) + "%)" : "") + "</span></div>");
  const ice = wo.ice || {};
  if (ice.flag) left.push('<div class="wrow">' + wSvg(WSVG.carIce, false) + '<span>' + esc(String(ice.text)) + "</span></div>");

  // правая колонка: рассвет, закат, луна, магнитные бури
  const right = [];
  if (wo.sunrise) right.push('<div class="wrow">' + wSvg(WSVG.sunrise, false) + '<span>Рассвет ' + esc(String(wo.sunrise)) + "</span></div>");
  if (wo.sunset) right.push('<div class="wrow">' + wSvg(WSVG.sunset, false) + '<span>Закат ' + esc(String(wo.sunset)) + "</span></div>");
  const moon = wo.moon || {};
  if (moon.name) {
    right.push('<div class="wrow">' + wMoonIcon(Number(moon.frac), !!moon.waxing) + "<span>Луна - " + esc(String(moon.name)) + (moon.illum != null ? ", освещённость " + Math.round(Number(moon.illum)) + "%" : "") + (moon.waxing ? ", растущая" : ", убывающая") + "</span></div>");
  }
  const storm = wo.storm || {};
  const stormOn = Number(storm.level) >= 1 || Number(storm.kp) >= 3;
  const stormText = storm.text || "Магнитные бури: нет данных";
  right.push('<div class="wrow' + (stormOn ? " wstorm" : "") + '">' + wSvg(WSVG.bolt, false) + "<span>" + esc(String(stormText)) + "</span></div>");

  // мини-карта осадков на 12 часов + ссылка на карту осадков Яндекс Погоды
  const ph = Array.isArray(wo.precipHours) ? wo.precipHours : [];
  let precipMap = "";
  if (ph.length || wo.precipMapUrl) {
    const bars = ph.map((p) => {
      const mm = Number(p.mm) || 0;
      const prob = p.prob == null ? 0 : Number(p.prob) || 0;
      const level = Math.max(Math.min(mm / 2, 1), (prob / 100) * 0.7);
      const color = level <= 0.02 ? "rgba(127,180,232,0.14)" : level < 0.35 ? "#7fc9e8" : level < 0.7 ? "#4ea3e0" : "#2f7fd0";
      const height = Math.round(4 + level * 26);
      return '<div class="wpmhour" title="' + esc(String(p.hour || "")) + ": " + mm.toFixed(1) + " мм, " + prob + '%"><div class="wpmbar" style="height:' + height + "px;background:" + color + '"></div><span>' + esc(String((p.hour || "").slice(0, 2))) + "</span></div>";
    }).join("");
    const btn = '<a class="wpmlink" href="#" data-weathermap="' + esc(String(wo.city || "")) + '">Карта осадков ↗</a>';
    precipMap = '<div class="wpmap"><div class="wpmtitle">Осадки по часам (12 ч)</div>' +
      (bars ? '<div class="wpmhours">' + bars + "</div>" : "") + btn + "</div>";
  }

  const lines = [];
  lines.push('<div class="wcard">');
  lines.push(top);
  lines.push('<div class="wcols"><div class="wcol wcol-l">' + left.join("") + '</div><div class="wcol wcol-r">' + right.join("") + "</div></div>");
  if (precipMap) lines.push(precipMap);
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
  if (!text && !attachFiles.length) return;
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
    botEl.innerHTML = sp.data ? buildWeatherCardHtml(sp.data) : mdRender(fixNewsMarkdown(sp.text));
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
    // ответ вне очереди (погода и т.п. при занятом чате) - не трогаем идущий ответ
    if (ev.side) {
      const sideErr = addMsg("bot", "Ошибка: " + ev.text);
      sideErr.classList.add("err");
      if (ev.userText && !inputEl.value.trim()) setInputText(ev.userText);
      chatEl.scrollTop = chatEl.scrollHeight;
      return;
    }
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
    // ответ вне очереди (погода при занятом чате): отдельное сообщение, идущий ответ не трогаем
    if (ev.side) {
      const sideEl = addMsg("bot", "");
      const spSide = weatherSplit(ev.text || "");
      sideEl.innerHTML = spSide.data ? buildWeatherCardHtml(spSide.data) : mdRender(fixNewsMarkdown(spSide.text));
      addSpeakBtn(sideEl, ev.text || "");
      chatEl.scrollTop = chatEl.scrollHeight;
      return;
    }
    // ответ пришёл только готовым текстом (без потока) - создаём новое сообщение,
    // иначе он затрёт предыдущий ответ
    if (!botEl) {
      botEl = addMsg("bot", "");
      botEl.classList.add("empty");
      botRaw = "";
    }
    botRaw = ev.text;
    const spf = weatherSplit(botRaw);
    botEl.innerHTML = spf.data ? buildWeatherCardHtml(spf.data) : mdRender(fixNewsMarkdown(spf.text));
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
      botEl.innerHTML = spd.data ? buildWeatherCardHtml(spd.data) : mdRender(fixNewsMarkdown(spd.text));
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
  const m = e.target && e.target.closest ? e.target.closest("a[data-weathermap]") : null;
  if (m) {
    e.preventDefault();
    window.bait.weatherMapOpen(m.dataset.weathermap || "");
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
    localStorage.setItem(HIST_KEY, JSON.stringify(sentHistory.slice(-200)));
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
    addMsg("bot", "Подожди, я ещё отвечаю - потом нажми кнопку с микрофоном.");
    return;
  }
  micBusy = true;
  micBtn.classList.add("rec");
  micBtn.title = "идёт запись — нажми, чтобы остановить";
  micBtn.setAttribute("aria-label", "идёт запись — остановить");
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
    micBtn.title = "голосовой ввод: нажми и говори (Vosk) · горячая клавиша Ctrl+Shift+Space";
    micBtn.setAttribute("aria-label", "голосовой ввод");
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

function collectUpdReq() {
  const req = { app: false, components: [] };
  const appChk = updList.querySelector("input[data-upd-app]");
  if (appChk && appChk.checked) req.app = true;
  for (const box of updList.querySelectorAll("input[data-upd-comp]")) {
    if (box.checked) req.components.push(box.dataset.updComp);
  }
  return req;
}

function showUpdates(r) {
  if (!r || updBusy) return;
  const items = [];
  updReq = { app: false, components: [] };
  if (r.app && r.app.available) {
    const notes = String(r.app.notes || "");
    const notesHaveInstall = /установится поверх/i.test(notes);
    const sizeLine = r.app.size ? '<div class="v upd-size">Скачать из интернета: ' + mbText(r.app.size) + "</div>" : "";
    items.push(
      '<div class="upd-item"><label class="upd-chk"><input type="checkbox" data-upd-app checked /><span class="upd-body">' +
        '<div class="t">Байт: ' +
        esc(r.app.current) +
        " → " +
        esc(r.app.latest) +
        "</div>" +
        sizeLine +
        (notes ? '<div class="v upd-notes">' + renderUpdNotes(notes) + "</div>" : "") +
        (notesHaveInstall ? "" : '<div class="v">программа установится поверх, беседы и настройки сохранятся</div>') +
        "</span></label></div>",
    );
  }
  for (const c of r.components || []) {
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
    items.push(
      '<div class="upd-item"><label class="upd-chk"><input type="checkbox" data-upd-comp="' +
        esc(c.id) +
        '" /><span class="upd-body"><div class="t">' +
        esc(c.title) +
        '</div><div class="v">' +
        parts +
        "</div></span></label></div>",
    );
  }
  if (!items.length) return;
  updTitle.textContent = "Доступны обновления";
  updSub.textContent = "Отметь нужные пункты и нажми «Обновить». Остальные останутся на потом.";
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
  updReq = collectUpdReq();
  if (!updReq.app && !updReq.components.length) {
    updSub.textContent = "Отметь хотя бы одно обновление.";
    return;
  }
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
    updReq = { app: false, components: r.failed.map((f) => f.id).filter(Boolean) };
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

// ---------- музыка: свободные треки и своя папка (плеер) ----------
const musicBtnEl = document.getElementById("musicBtn");
const musicPanel = document.getElementById("musicPanel");
const musicListEl = document.getElementById("musicList");
const musicSearchEl = document.getElementById("musicSearch");
const musicFindBtn = document.getElementById("musicFindBtn");
const musicNoteEl = document.getElementById("musicNote");
const musicFreeBox = document.getElementById("musicFreeBox");
const musicLocalBox = document.getElementById("musicLocalBox");
const musicTabFreeEl = document.getElementById("musicTabFree");
const musicTabLocalEl = document.getElementById("musicTabLocal");
const musicDirBtn = document.getElementById("musicDirBtn");
const musicRescan = document.getElementById("musicRescan");
const musicDirInfoEl = document.getElementById("musicDirInfo");
const musicRecBtn = document.getElementById("musicRec");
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

// локальная музыка идёт через эквалайзер (Web Audio), а свободная (archive.org/ Audius)
// молчит через Web Audio, если поток кросс-доменный без CORS. Поэтому для http(s)-треков
// отдельный элемент напрямую в устройство, мимо эквалайзера.
// musicAudio - тот элемент, который сейчас активен (его читают таймер и кнопки).
const musicAudioEq = new Audio();
musicAudioEq.preload = "none";
const musicAudioDirect = new Audio();
musicAudioDirect.preload = "none";
let musicAudio = musicAudioEq;
let musicVolume = 0.8;
let musicSource = "free";
let musicCur = null;
let musicLastTrack = null;
let musicQueue = [];
let musicIdx = -1;
let musicPlaying = false;
let musicLoaded = false;
let musicShown = false;

let localAll = [];
let extraTracks = [];
let hiddenTracks = [];
let localOrder = [];
let playlists = [];
let plActive = "";
let musicShuffle = false;
let musicRepeat = 0;

let aimpTrackCache = new Map();
let aimpPlSearchQ = "";
let aimpPlAdv = { title: "", artist: "", album: "" };
let aimpPlSelPath = "";
let aimpDragPath = "";
let aimpDragAt = 0;
let aimpPlSortBy = "default";
let aimpPlSortDir = "asc";
let aimpPlNumbersOn = true, aimpPlDurationsOn = true, aimpPlCounterOn = true;
let aimpPlClickPlay = true, aimpPlRememberLast = true;
let aimpEqOpen = false, aimpListOpen = true;
let aimpSuggest = null;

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
  const vol = radioIsDucked() ? Math.min(musicVolume, RADIO_DUCK_VOLUME) : musicVolume;
  musicAudioEq.volume = vol;
  musicAudioDirect.volume = vol;
  const pct = Math.round(musicVolume * 100);
  const v = document.getElementById("aimpVol");
  if (v) v.value = String(pct);
  const vv = document.getElementById("aimpVolVal");
  if (vv) vv.textContent = String(pct);
  const sv = document.getElementById("setMusicVolume");
  if (sv) sv.value = String(pct);
  const svv = document.getElementById("setMusicVolumeVal");
  if (svv) svv.textContent = String(pct);
  if (miniVolEl) miniVolEl.value = String(pct);
  if (miniVolValEl) miniVolValEl.textContent = String(pct);
}

function musicSetVolume(v, save) {
  const n = Number(v);
  musicVolume = Math.round(Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0.8)) * 100) / 100;
  musicApplyVolume();
  if (save) {
    try { window.bait.settingsSet({ musicVolume: musicVolume }); } catch (e) {}
  }
}

function musicPaintDir(d) {
  if (!musicDirInfoEl) return;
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

function musicQualityOf(t) {
  if (!t) return "";
  const br = Math.round(Number(t.bitrate) || 0);
  return br > 0 ? br + " кб/с" : "";
}

function musicTrackLabel(t) {
  const artist = String((t && t.artist) || "").trim();
  const title = String((t && t.title) || "").trim() || "(без названия)";
  return artist ? artist + " - " + title : title;
}

function musicDurText(t) {
  const d = Number(t && t.duration) || 0;
  return d > 0 ? musicFmt(d) : "";
}

function musicLineSub(t, playing, extra) {
  const parts = [];
  parts.push(t && t.artist ? t.artist : musicArtistOf(t));
  const q = musicQualityOf(t);
  if (q) parts.push(q);
  parts.push(extra || (playing ? "играет" : "пауза"));
  return parts.join(" · ");
}

function musicFmt(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (x) => String(x).padStart(2, "0");
  return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
}

// ---------- вспомогательное: хеш, картинки, формат, сохранить трек ----------
function aimpHash(s) {
  let h = 5381;
  for (let i = 0; i < String(s || "").length; i++) h = ((h * 31 + String(s).charCodeAt(i)) | 0) >>> 0;
  return h >>> 0;
}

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

function aimpFmtLine(t) {
  const br = t && Number(t.bitrate) ? Math.round(Number(t.bitrate)) : 0;
  const sr = t && t.sampleRate ? Math.round(Number(t.sampleRate) / 1000) : 44;
  if (br > 0) return "MP3 " + sr + " кГц " + br + " кбит/с Stereo";
  return "MP3 44 кГц ~192 кбит/с Stereo";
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
  if (musicRecBtn) musicRecBtn.disabled = true;
  try {
    const r = await window.bait.musicSave(musicCur);
    if (r && r.ok) musicToast("Сохранено на рабочий стол: " + r.name, 3200);
    else musicToast("Не удалось сохранить: " + ((r && r.error) || "ошибка"), 2800);
  } catch (e) {
    musicToast("Не удалось сохранить: " + String(e.message || e), 2800);
  } finally {
    if (musicRecBtn) musicRecBtn.disabled = false;
  }
}

// ---------- своя папка: база треков, фильтр, сортировка ----------
function mpKey(p) {
  return String(p || "").replace(/\//g, "\\").toLowerCase();
}

function aimpNorm(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е");
}

function aimpPathUrl(p) {
  const path = String(p || "").replace(/\\/g, "/");
  return "file:///" + path.split("/").map((x, i) => (i === 0 && /^[a-z]:$/i.test(x)) ? x : encodeURIComponent(x)).join("/");
}

function aimpCacheTrack(t) {
  if (t && t.path && (t.source === "local" || !t.source)) aimpTrackCache.set(mpKey(t.path), t);
}

function musicTrackFromPath(p) {
  const path = String(p || "");
  const k = mpKey(path);
  const cached = aimpTrackCache.get(k);
  if (cached) return cached;
  const base = path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
  return { id: "loc:" + k, source: "local", title: base, artist: "", album: "", duration: 0, bitrate: 0, url: aimpPathUrl(path), path: path };
}

function plIdNew() {
  return "pl" + Date.now().toString(36) + Math.floor(Math.random() * 100);
}

function plActiveObj() {
  return playlists.find((p) => p.id === plActive) || null;
}

function plSaveSoon() {
  try { window.bait.settingsSet({ playlists: playlists, playlistActive: plActive }); } catch (e) {}
}

function aimpSaveTracks() {
  try { window.bait.settingsSet({ extraTracks: extraTracks, hiddenTracks: hiddenTracks, localOrder: localOrder }); } catch (e) {}
}

// треки базового списка текущей вкладки (без фильтра и сортировки)
function aimpPlBase() {
  const cur = plActiveObj();
  const out = [];
  const seen = new Set();
  if (cur) {
    for (const p of cur.tracks) {
      const k = mpKey(p);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(musicTrackFromPath(p));
    }
    return out;
  }
  const hid = new Set(hiddenTracks.map(mpKey));
  const raw = [];
  for (const arr of [localAll, extraTracks]) {
    for (const t of arr) {
      if (!t || !t.path) continue;
      const k = mpKey(t.path);
      if (hid.has(k) || seen.has(k)) continue;
      seen.add(k);
      raw.push(t);
    }
  }
  if (!localOrder.length) return raw;
  const byKey = new Map(raw.map((t) => [mpKey(t.path), t]));
  const used = new Set();
  const ordered = [];
  for (const p of localOrder) {
    const k = mpKey(p);
    const t = byKey.get(k);
    if (t && !used.has(k)) {
      used.add(k);
      ordered.push(t);
    }
  }
  for (const t of raw) {
    const k = mpKey(t.path);
    if (!used.has(k)) {
      used.add(k);
      ordered.push(t);
    }
  }
  return ordered;
}

function aimpPlSortVal(t, by) {
  if (by === "title") return aimpNorm(t.title);
  if (by === "artist") return aimpNorm(t.artist);
  if (by === "duration") return Number(t.duration) || 0;
  if (by === "path") return mpKey(t.path || t.url);
  return 0;
}

function aimpPlSort(list, by, dir) {
  const arr = list.slice();
  if (!by || by === "default") return arr;
  const sign = dir === "desc" ? -1 : 1;
  arr.sort((a, b) => {
    const va = aimpPlSortVal(a, by), vb = aimpPlSortVal(b, by);
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * sign;
    return String(va).localeCompare(String(vb), "ru") * sign;
  });
  return arr;
}

function aimpPlMatch(t, q) {
  if (!q) return true;
  const hay = aimpNorm([t.title, t.artist, t.album, t.path].join(" "));
  const words = aimpNorm(q).split(/\s+/).filter(Boolean);
  for (const w of words) if (hay.indexOf(w) < 0) return false;
  return true;
}

function aimpPlVisible() {
  let list = aimpSuggest ? aimpSuggest.slice() : aimpPlBase();
  const q = String(aimpPlSearchQ || "").trim();
  const at = aimpNorm(aimpPlAdv.title).trim();
  const aa = aimpNorm(aimpPlAdv.artist).trim();
  const ab = aimpNorm(aimpPlAdv.album).trim();
  if (q || at || aa || ab) {
    list = list.filter((t) => {
      if (q && !aimpPlMatch(t, q)) return false;
      if (at && aimpNorm(t.title).indexOf(at) < 0) return false;
      if (aa && aimpNorm(t.artist).indexOf(aa) < 0) return false;
      if (ab && aimpNorm(t.album).indexOf(ab) < 0) return false;
      return true;
    });
  }
  return aimpPlSort(list, aimpPlSortBy, aimpPlSortDir);
}

function aimpRowIsCurrent(t) {
  if (!musicCur || !t) return false;
  if (musicCur.path && t.path) return mpKey(musicCur.path) === mpKey(t.path);
  return !!(musicCur.id && musicCur.id === t.id);
}

function aimpRowIsLast(t) {
  if (musicCur || !musicLastTrack || !t) return false;
  if (musicLastTrack.path && t.path) return mpKey(musicLastTrack.path) === mpKey(t.path);
  return !!(musicLastTrack.id && musicLastTrack.id === t.id);
}

// ---------- ручной порядок треков (перетаскивание строк) ----------
function aimpReorderPaths(paths, dragPath, targetPath, before) {
  const out = (paths || []).slice();
  const kd = mpKey(dragPath);
  const kt = mpKey(targetPath);
  const from = out.findIndex((p) => mpKey(p) === kd);
  if (from < 0) return null;
  const moved = out.splice(from, 1)[0];
  let to = out.findIndex((p) => mpKey(p) === kt);
  if (to < 0) return null;
  if (!before) to += 1;
  out.splice(to, 0, moved);
  return out;
}

function aimpClearDropMarks() {
  const box = document.getElementById("plPlaylist");
  if (!box) return;
  for (const el of Array.from(box.querySelectorAll(".pl-drop-top,.pl-drop-bottom,.pl-dragging"))) {
    el.classList.remove("pl-drop-top", "pl-drop-bottom", "pl-dragging");
  }
}

function aimpPlMove(dragPath, targetPath, before) {
  const kd = mpKey(dragPath);
  const kt = mpKey(targetPath);
  if (!kd || !kt || kd === kt) return;
  // ручной порядок имеет смысл только без сортировки - сбрасываем её
  if (aimpPlSortBy && aimpPlSortBy !== "default") {
    aimpPlSortBy = "default";
    aimpPlSortDir = "asc";
    try { window.bait.settingsSet({ plSortBy: "default", plSortDir: "asc" }); } catch (e) {}
    musicToast("Сортировка сброшена - порядок снова ручной", 1800);
  }
  const cur = plActiveObj();
  if (cur) {
    const next = aimpReorderPaths(cur.tracks, dragPath, targetPath, before);
    if (!next) return;
    cur.tracks = next;
  } else {
    const base = aimpPlBase();
    const next = aimpReorderPaths(base.map((t) => t.path), dragPath, targetPath, before);
    if (!next) return;
    localOrder = next;
    aimpSaveTracks();
  }
  plSaveSoon();
  aimpSuggest = null;
  aimpPlSelPath = dragPath;
  aimpPlRender();
  if (musicQueue.length) {
    const vis = aimpPlVisible();
    if (vis.length) {
      const curTrack = musicCur;
      musicQueue = vis.slice();
      musicIdx = curTrack ? vis.findIndex((t) => aimpRowIsCurrent(t)) : -1;
    }
  }
}

function aimpPlRender() {
  const box = document.getElementById("plPlaylist");
  if (!box) return;
  const list = aimpPlVisible();
  box.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    const row = document.createElement("div");
    row.className = "pl-row" + (i % 2 ? " pl-odd" : "");
    if (aimpRowIsCurrent(t)) row.classList.add("pl-current");
    else if (aimpRowIsLast(t)) row.classList.add("pl-last");
    if (aimpPlSelPath && t.path && mpKey(t.path) === mpKey(aimpPlSelPath)) row.classList.add("pl-selected");
    if (t.path) {
      row.draggable = true;
      row.dataset.path = t.path;
      row.addEventListener("dragstart", (e) => {
        aimpDragPath = t.path;
        try {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", t.path);
        } catch (er) {}
        row.classList.add("pl-dragging");
      });
      row.addEventListener("dragend", () => {
        aimpDragPath = "";
        aimpDragAt = Date.now();
        aimpClearDropMarks();
      });
      row.addEventListener("dragover", (e) => {
        if (!aimpDragPath || mpKey(aimpDragPath) === mpKey(t.path)) return;
        e.preventDefault();
        e.stopPropagation();
        try { e.dataTransfer.dropEffect = "move"; } catch (er) {}
        const r = row.getBoundingClientRect();
        const top = e.clientY < r.top + r.height / 2;
        for (const el of Array.from(box.querySelectorAll(".pl-drop-top,.pl-drop-bottom"))) {
          el.classList.remove("pl-drop-top", "pl-drop-bottom");
        }
        row.classList.add(top ? "pl-drop-top" : "pl-drop-bottom");
      });
      row.addEventListener("dragleave", () => {
        row.classList.remove("pl-drop-top", "pl-drop-bottom");
      });
      row.addEventListener("drop", (e) => {
        if (!aimpDragPath) return;
        e.preventDefault();
        e.stopPropagation();
        const r = row.getBoundingClientRect();
        const before = e.clientY < r.top + r.height / 2;
        const drag = aimpDragPath;
        aimpDragPath = "";
        aimpDragAt = Date.now();
        aimpClearDropMarks();
        if (mpKey(drag) !== mpKey(t.path)) aimpPlMove(drag, t.path, before);
      });
    }
    if (aimpPlNumbersOn) {
      const num = document.createElement("span");
      num.className = "pl-num";
      num.textContent = String(i + 1);
      row.appendChild(num);
    }
    const nm = document.createElement("span");
    nm.className = "pl-title";
    nm.textContent = musicTrackLabel(t);
    row.appendChild(nm);
    if (aimpPlDurationsOn) {
      const dur = document.createElement("span");
      dur.className = "pl-dur";
      dur.textContent = musicDurText(t);
      row.appendChild(dur);
    }
    row.onclick = () => { if (Date.now() - aimpDragAt < 300) return; aimpPlRowClick(list, i); };
    row.ondblclick = () => { if (!aimpPlClickPlay) aimpPlRowClick(list, i, true); };
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (t.path) aimpPlSelPath = t.path;
      aimpPlRender();
      plMenuShow(
        row,
        [{ label: "Удалить трек", fn: () => { aimpPlSelPath = t.path || ""; aimpPlRemoveSel(); } }],
        { x: e.clientX, y: e.clientY },
      );
    });
    frag.appendChild(row);
  }
  box.appendChild(frag);
  const empty = document.getElementById("plEmpty");
  if (empty) empty.style.display = list.length ? "none" : "block";
  const ctr = document.getElementById("plCounter");
  if (ctr) {
    let dur = 0;
    for (const t of list) dur += Number(t.duration) || 0;
    ctr.textContent = list.length + " треков - " + musicFmt(dur);
    ctr.style.display = aimpPlCounterOn ? "" : "none";
  }
}

function aimpAutoScroll() {
  const box = document.getElementById("plPlaylist");
  if (!box) return;
  const el = box.querySelector(".pl-current") || box.querySelector(".pl-last");
  if (el && el.scrollIntoView) {
    try { el.scrollIntoView({ block: "nearest" }); } catch (e) {}
  }
}

function aimpPlRowClick(list, i, force) {
  const t = list && list[i];
  if (!t) return;
  aimpPlSelPath = t.path || "";
  if (aimpPlClickPlay || force) {
    const same = aimpRowIsCurrent(t);
    if (same && !force) {
      aimpPlayToggle();
      aimpPlRender();
      return;
    }
    musicQueue = list.slice();
    musicIdx = i;
    aimpSuggest = null;
    musicPlayTrack(t);
    return;
  }
  aimpPlRender();
}

// ---------- вкладки и управление плейлистами ----------
function aimpPlTabsRender() {
  const tabs = document.getElementById("plTabs");
  if (!tabs) return;
  for (const old of Array.from(tabs.querySelectorAll(".pl-tab"))) old.remove();
  const plus = document.getElementById("plTabNew");
  const mk = (id, name) => {
    const d = document.createElement("div");
    d.className = "pl-tab" + (plActive === id ? " on" : "");
    d.dataset.pl = id;
    const nm = document.createElement("span");
    nm.className = "pl-tab-name";
    nm.textContent = name;
    d.appendChild(nm);
    if (id !== "") {
      const del = document.createElement("span");
      del.className = "pl-tab-del";
      del.textContent = "×";
      del.title = "удалить плейлист";
      del.onclick = (e) => { e.stopPropagation(); aimpPlAskDelete(id); };
      d.appendChild(del);
    }
    d.onclick = () => {
      if (plActive === id) return;
      plActive = id;
      aimpPlSelPath = "";
      aimpSuggest = null;
      const list = aimpPlVisible();
      musicQueue = list.slice();
      musicIdx = musicCur ? list.findIndex((t) => aimpRowIsCurrent(t)) : -1;
      plSaveSoon();
      aimpPlTabsRender();
      aimpPlRender();
    };
    d.ondblclick = () => { if (id !== "") aimpPlRename(id); };
    return d;
  };
  const add = (el) => { if (plus) tabs.insertBefore(el, plus); else tabs.appendChild(el); };
  add(mk("", "Моя папка"));
  for (const p of playlists) add(mk(p.id, p.name));
}

let plModalCb = null;
function aimpPlModal(title, initial, cb) {
  const m = document.getElementById("plModal");
  if (!m) return;
  const t = document.getElementById("plModalTitle");
  if (t) t.textContent = title || "Название";
  const inp = document.getElementById("plModalInput");
  if (inp) inp.value = initial || "";
  plModalCb = cb || null;
  m.classList.add("on");
  setTimeout(() => { if (inp) { inp.focus(); inp.select(); } }, 30);
}
function aimpPlModalClose() {
  const m = document.getElementById("plModal");
  if (m) m.classList.remove("on");
  plModalCb = null;
}
function aimpPlModalOk() {
  const inp = document.getElementById("plModalInput");
  const name = String(inp ? inp.value : "").trim().slice(0, 40);
  const cb = plModalCb;
  plModalCb = null;
  const m = document.getElementById("plModal");
  if (m) m.classList.remove("on");
  if (name && cb) cb(name);
}

let plConfirmCb = null;
function aimpPlConfirm(text, cb) {
  const m = document.getElementById("plConfirm");
  const t = document.getElementById("plConfirmText");
  if (t) t.textContent = text || "";
  plConfirmCb = cb || null;
  if (m) m.classList.add("on");
}
function aimpPlConfirmClose() {
  const m = document.getElementById("plConfirm");
  if (m) m.classList.remove("on");
  plConfirmCb = null;
}
function aimpPlConfirmYes() {
  const cb = plConfirmCb;
  plConfirmCb = null;
  const m = document.getElementById("plConfirm");
  if (m) m.classList.remove("on");
  if (cb) cb();
}

function aimpPlInfo(text) {
  const m = document.getElementById("plInfoModal");
  const t = document.getElementById("plInfoText");
  if (t) t.textContent = text || "";
  if (m) m.classList.add("on");
}
function aimpPlInfoClose() {
  const m = document.getElementById("plInfoModal");
  if (m) m.classList.remove("on");
}

let plMenuCloseFn = null;
function plMenuHide() {
  const menu = document.getElementById("plMenu");
  if (menu) menu.classList.remove("on");
  if (plMenuCloseFn) { try { plMenuCloseFn(); } catch (e) {} plMenuCloseFn = null; }
}
function plMenuShow(btn, items, pos) {
  const menu = document.getElementById("plMenu");
  if (!menu || !btn) return;
  plMenuHide();
  menu.innerHTML = "";
  for (const it of items) {
    if (it === "-") {
      const sep = document.createElement("div");
      sep.className = "pl-menu-sep";
      menu.appendChild(sep);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = it.label || "";
    if (it.on) b.classList.add("on");
    b.disabled = !!it.disabled;
    b.onclick = (e) => { e.stopPropagation(); plMenuHide(); if (it.fn) it.fn(); };
    menu.appendChild(b);
  }
  const r = pos && Number.isFinite(pos.x) ? { left: pos.x, right: pos.x, top: pos.y, bottom: pos.y } : btn.getBoundingClientRect();
  menu.classList.add("on");
  const mw = menu.offsetWidth || 200, mh = menu.offsetHeight || 0;
  let x = Math.min(r.left, window.innerWidth - mw - 6);
  let y = r.bottom + 4;
  if (y + mh > window.innerHeight - 6) y = Math.max(6, r.top - mh - 4);
  menu.style.left = Math.max(4, x) + "px";
  menu.style.top = y + "px";
  setTimeout(() => {
    const onDown = (ev) => { if (!menu.contains(ev.target)) plMenuHide(); };
    const onKey = (ev) => { if (ev.key === "Escape") plMenuHide(); };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    plMenuCloseFn = () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, 0);
}

function aimpPlNew(name) {
  const p = { id: plIdNew(), name: String(name || "Мой плейлист").trim().slice(0, 40) || "Мой плейлист", tracks: [] };
  playlists.push(p);
  plActive = p.id;
  aimpPlSelPath = "";
  aimpSuggest = null;
  plSaveSoon();
  aimpPlTabsRender();
  aimpPlRender();
  musicToast("Плейлист «" + p.name + "» создан", 2000);
}

function aimpPlRename(id) {
  const p = playlists.find((x) => x.id === id);
  if (!p) return;
  aimpPlModal("Переименовать плейлист", p.name, (name) => {
    p.name = name;
    plSaveSoon();
    aimpPlTabsRender();
  });
}

function aimpPlDup(id) {
  const p = playlists.find((x) => x.id === id);
  if (!p) return;
  const copy = { id: plIdNew(), name: (p.name + " (копия)").slice(0, 40), tracks: p.tracks.slice() };
  playlists.push(copy);
  plSaveSoon();
  aimpPlTabsRender();
  musicToast("Плейлист дублирован", 1900);
}

function aimpPlAskDelete(id) {
  const p = playlists.find((x) => x.id === id);
  if (!p) return;
  aimpPlConfirm("Удалить плейлист «" + p.name + "»?", () => {
    playlists = playlists.filter((x) => x.id !== id);
    if (plActive === id) { plActive = ""; aimpPlSelPath = ""; aimpSuggest = null; }
    plSaveSoon();
    aimpPlTabsRender();
    aimpPlRender();
    musicToast("Плейлист удалён", 1900);
  });
}

async function aimpPlAddPaths(paths) {
  const arr = (paths || []).filter((x) => typeof x === "string" && x);
  if (!arr.length) return;
  let tracks = [];
  try {
    const r = await window.bait.musicAddPaths(arr);
    tracks = (r && r.tracks) || [];
  } catch (e) { tracks = []; }
  if (!tracks.length) { musicToast("Аудиофайлы не найдены", 2400); return; }
  let added = 0;
  const cur = plActiveObj();
  if (cur) {
    const have = new Set(cur.tracks.map(mpKey));
    for (const t of tracks) {
      if (!t || !t.path) continue;
      aimpCacheTrack(t);
      const k = mpKey(t.path);
      if (have.has(k)) continue;
      have.add(k);
      cur.tracks.push(t.path);
      added++;
    }
  } else {
    const haveExtra = new Set(extraTracks.map((x) => mpKey(x && x.path)));
    const haveLocal = new Set(localAll.map((x) => mpKey(x && x.path)));
    const hid = new Set(hiddenTracks.map(mpKey));
    for (const t of tracks) {
      if (!t || !t.path) continue;
      aimpCacheTrack(t);
      const k = mpKey(t.path);
      if (hid.has(k)) {
        hiddenTracks = hiddenTracks.filter((p) => mpKey(p) !== k);
        hid.delete(k);
      }
      if (haveLocal.has(k) || haveExtra.has(k)) continue;
      haveExtra.add(k);
      extraTracks.push(t);
      added++;
    }
  }
  aimpSaveTracks();
  plSaveSoon();
  aimpSuggest = null;
  aimpPlTabsRender();
  aimpPlRender();
  musicToast(added ? "Добавлено треков: " + added : "Эти треки уже в списке", 2200);
}

async function aimpPickFiles() {
  try {
    const r = await window.bait.musicAddFiles();
    if (r && r.ok && r.paths && r.paths.length) aimpPlAddPaths(r.paths);
    else if (r && r.error && r.error !== "отменено") musicToast("Не получилось: " + r.error, 2400);
  } catch (e) {}
}

async function aimpPickFolder() {
  try {
    const r = await window.bait.musicAddFolder();
    if (r && r.ok && r.paths && r.paths.length) aimpPlAddPaths(r.paths);
    else if (r && r.error && r.error !== "отменено") musicToast("Не получилось: " + r.error, 2400);
  } catch (e) {}
}

function aimpPlAddAllLocal() {
  const cur = plActiveObj();
  if (!cur) { musicToast("Все треки папки уже в списке", 1900); return; }
  if (!localAll.length) { musicToast("Сначала выбери папку с музыкой", 2200); return; }
  let added = 0;
  const have = new Set(cur.tracks.map(mpKey));
  for (const t of localAll) {
    if (!t || !t.path) continue;
    aimpCacheTrack(t);
    const k = mpKey(t.path);
    if (have.has(k)) continue;
    have.add(k);
    cur.tracks.push(t.path);
    added++;
  }
  plSaveSoon();
  aimpPlTabsRender();
  aimpPlRender();
  musicToast(added ? "Добавлено в «" + cur.name + "»: " + added : "Уже в плейлисте", 2200);
}

function aimpPlRemoveSel() {
  const p = aimpPlSelPath;
  if (!p) { musicToast("Сначала выбери трек в списке", 2000); return; }
  const k = mpKey(p);
  const cur = plActiveObj();
  if (cur) {
    cur.tracks = cur.tracks.filter((x) => mpKey(x) !== k);
  } else {
    extraTracks = extraTracks.filter((x) => x && mpKey(x.path) !== k);
    localOrder = localOrder.filter((x) => mpKey(x) !== k);
    if (localAll.some((x) => x && mpKey(x.path) === k) && !hiddenTracks.some((x) => mpKey(x) === k)) hiddenTracks.push(p);
  }
  aimpPlSelPath = "";
  aimpSuggest = null;
  plSaveSoon();
  aimpSaveTracks();
  aimpPlTabsRender();
  aimpPlRender();
  musicToast("Трек убран из списка", 1900);
}

function aimpPlClear() {
  const cur = plActiveObj();
  aimpPlConfirm(cur ? "Очистить плейлист «" + cur.name + "»?" : "Очистить список «Моя папка»?", () => {
    if (cur) {
      cur.tracks = [];
    } else {
      for (const t of aimpPlBase()) {
        if (!t.path) continue;
        const k = mpKey(t.path);
        if (!hiddenTracks.some((x) => mpKey(x) === k)) hiddenTracks.push(t.path);
      }
      extraTracks = [];
      localOrder = [];
    }
    aimpPlSelPath = "";
    aimpSuggest = null;
    plSaveSoon();
    aimpSaveTracks();
    aimpPlTabsRender();
    aimpPlRender();
    musicToast("Список очищен", 1900);
  });
}

function aimpPlExportM3u() {
  const list = aimpPlVisible();
  let text = "#EXTM3U\n";
  for (const t of list) {
    const dur = Math.round(Number(t.duration) || 0);
    const label = [t.artist, t.title].filter(Boolean).join(" - ") || t.path || "";
    text += "#EXTINF:" + dur + "," + label + "\n" + (t.path || t.url || "") + "\n";
  }
  const cur = plActiveObj();
  const name = (cur ? cur.name : "Моя папка") + ".m3u";
  try {
    window.bait.musicM3uExport(name, text).then((r) => {
      if (r && r.ok) musicToast("Плейлист сохранён", 2200);
      else if (r && r.error && r.error !== "отменено") musicToast("Не удалось: " + r.error, 2400);
    }).catch(() => {});
  } catch (e) {}
}

async function aimpPlImportM3u() {
  let r = null;
  try { r = await window.bait.musicM3uImport(); } catch (e) {}
  if (!r || !r.ok) {
    if (r && r.error && r.error !== "отменено") musicToast("Не удалось: " + r.error, 2400);
    return;
  }
  if (!r.paths || !r.paths.length) { musicToast("В плейлисте нет аудиофайлов", 2200); return; }
  aimpPlAddPaths(r.paths);
}

function aimpPlInfoShow() {
  const list = aimpPlVisible();
  let dur = 0;
  for (const t of list) dur += Number(t.duration) || 0;
  const cur = plActiveObj();
  const lines = [
    "Плейлист: " + (cur ? cur.name : "Моя папка"),
    "Треков в списке: " + list.length,
    "Общая длительность: " + musicFmt(dur),
  ];
  if (cur) lines.push("Путей в плейлисте: " + cur.tracks.length);
  else lines.push("Треков папки: " + localAll.length + ", добавлено: " + extraTracks.length + ", скрыто: " + hiddenTracks.length);
  aimpPlInfo(lines.join("\n"));
}

function aimpPlTrackInfo() {
  const list = aimpPlVisible();
  let t = aimpPlSelPath ? list.find((x) => x.path && mpKey(x.path) === mpKey(aimpPlSelPath)) : null;
  if (!t) t = musicCur;
  if (!t) { musicToast("Сначала выбери трек", 2000); return; }
  const lines = [
    "Название: " + (t.title || "-"),
    "Исполнитель: " + (t.artist || "-"),
    "Альбом: " + (t.album || "-"),
    "Длительность: " + (Number(t.duration) > 0 ? musicFmt(t.duration) : "-"),
    "Битрейт: " + (Number(t.bitrate) > 0 ? Math.round(Number(t.bitrate)) + " кбит/с" : "-"),
    "Путь: " + (t.path || t.url || "-"),
  ];
  aimpPlInfo(lines.join("\n"));
}

function aimpPlSortApply(by, dir) {
  aimpPlSortBy = by || "default";
  aimpPlSortDir = dir === "desc" ? "desc" : "asc";
  try { window.bait.settingsSet({ plSortBy: aimpPlSortBy, plSortDir: aimpPlSortDir }); } catch (e) {}
  aimpPlRender();
}

function aimpPlSearchChanged() {
  const el = document.getElementById("plSearch");
  aimpPlSearchQ = el ? el.value : "";
  aimpPlRender();
}

function aimpPlAdvChanged() {
  const v = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ""; };
  aimpPlAdv = { title: v("advTitle"), artist: v("advArtist"), album: v("advAlbum") };
  aimpPlRender();
}

function aimpPlAdvReset() {
  for (const id of ["advTitle", "advArtist", "advAlbum"]) {
    const e = document.getElementById(id);
    if (e) e.value = "";
  }
  aimpPlAdv = { title: "", artist: "", album: "" };
  aimpPlRender();
}

function aimpWireDrop() {
  const zones = [document.getElementById("plPlaylistBox"), musicPanel];
  const handle = (e, z) => {
    e.preventDefault();
    if (z.id === "plPlaylistBox") z.classList.remove("pl-dragover");
    const files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    const paths = [];
    for (const f of files) {
      let p = "";
      try { p = window.bait.filePathOf ? window.bait.filePathOf(f) : ""; } catch (er) {}
      if (!p) { try { p = f.path || ""; } catch (er) {} }
      if (p) paths.push(p);
    }
    if (paths.length) aimpPlAddPaths(paths);
  };
  for (const z of zones) {
    if (!z) continue;
    z.addEventListener("dragover", (e) => {
      e.preventDefault();
      try { e.dataTransfer.dropEffect = "copy"; } catch (er) {}
      if (z.id === "plPlaylistBox") z.classList.add("pl-dragover");
    });
    z.addEventListener("dragleave", (e) => {
      if (z.id === "plPlaylistBox" && !z.contains(e.relatedTarget)) z.classList.remove("pl-dragover");
    });
    z.addEventListener("drop", (e) => {
      if (z.id === "plPlaylistBox") e.stopPropagation();
      handle(e, z);
    });
  }
}

// ---------- скины плеера ----------
const AIMP_SKINS = {
  aimpGreen: { name: "Зелёный", cls: "skin-aimpGreen", bg: "#0b120c", accent: "#2ee66b" },
  aimpBlue: { name: "Синий", cls: "skin-aimpBlue", bg: "#091320", accent: "#4fa8ff" },
  aimpPurple: { name: "Фиолетовый", cls: "skin-aimpPurple", bg: "#140b20", accent: "#b46cff" },
  aimpOrange: { name: "Оранжевый", cls: "skin-aimpOrange", bg: "#1a0f07", accent: "#ff9a2e" },
  aimpRed: { name: "Красный", cls: "skin-aimpRed", bg: "#1a0a0b", accent: "#ff5a5a" },
  graphite: { name: "Ночной графит", cls: "skin-graphite", bg: "#101216", accent: "#9fb0c4" },
  light: { name: "Светлый", cls: "skin-light", bg: "#eef2f7", accent: "#0d9488" },
};
let aimpSkin = "aimpGreen";

function aimpSkinCssVar(css, name) {
  const m = String(css || "").match(new RegExp(name + "\\s*:\\s*([^;}]+)"));
  return m ? m[1].trim() : "";
}

function aimpSkinApply(name, save) {
  const key = name && AIMP_SKINS[name] ? name : "aimpGreen";
  const s = AIMP_SKINS[key] || AIMP_SKINS.aimpGreen;
  const el = musicPanel || document.getElementById("musicPanel");
  if (el) {
    for (const k of Object.keys(AIMP_SKINS)) {
      const c = AIMP_SKINS[k] && AIMP_SKINS[k].cls;
      if (c) el.classList.remove(c);
      if (AIMP_SKINS[k] && AIMP_SKINS[k].cls && k.indexOf("user:") === 0) el.classList.remove(AIMP_SKINS[k].cls);
    }
    el.classList.add("music-player-skin");
    if (s.cls) el.classList.add(s.cls);
  }
  let st = document.getElementById("musicSkinStyle");
  if (!st) {
    st = document.createElement("style");
    st.id = "musicSkinStyle";
    document.head.appendChild(st);
  }
  st.textContent = s.cls ? "" : String(s.css || "");
  aimpSkin = key;
  if (save) {
    try { window.bait.settingsSet({ musicSkin: key }); } catch (e) {}
  }
  for (const id of ["aimpSkinSel", "aimpSkinSel2"]) {
    const sel = document.getElementById(id);
    if (sel && AIMP_SKINS[key]) sel.value = key;
  }
}

function aimpSkinList() {
  for (const id of ["aimpSkinSel", "aimpSkinSel2"]) {
    const sel = document.getElementById(id);
    if (!sel) continue;
    sel.innerHTML = "";
    for (const k of Object.keys(AIMP_SKINS)) {
      const s = AIMP_SKINS[k];
      if (!s) continue;
      const o = document.createElement("option");
      o.value = k;
      o.textContent = s.name || k;
      sel.appendChild(o);
    }
    if (AIMP_SKINS[aimpSkin]) sel.value = aimpSkin;
  }
}

function aimpSkinCardsRender() {
  const wrap = document.getElementById("aimpSkinCards2");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const k of Object.keys(AIMP_SKINS)) {
    const s = AIMP_SKINS[k];
    if (!s) continue;
    const card = document.createElement("div");
    card.className = "pl-skin-card" + (aimpSkin === k ? " on" : "");
    const nm = document.createElement("div");
    nm.className = "pl-skin-name";
    nm.textContent = s.name || k;
    card.appendChild(nm);
    const mini = document.createElement("div");
    mini.className = "pl-skin-mini";
    const bg = s.bg || "#141c26", ac = s.accent || "#2ecc40";
    for (const c of [bg, ac]) {
      const i = document.createElement("i");
      i.style.background = c;
      mini.appendChild(i);
    }
    card.appendChild(mini);
    const setBtn = document.createElement("button");
    setBtn.type = "button";
    setBtn.className = "pl-skin-set";
    setBtn.textContent = "Установить";
    setBtn.onclick = () => {
      aimpSkinApply(k, true);
      aimpSkinCardsRender();
    };
    card.appendChild(setBtn);
    if (k.indexOf("user:") === 0) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "pl-skin-del";
      delBtn.textContent = "Удалить";
      delBtn.onclick = () => {
        aimpSkinDeleteUser(k);
        aimpSkinCardsRender();
      };
      card.appendChild(delBtn);
    }
    wrap.appendChild(card);
  }
}

function aimpSkinDeleteUser(key) {
  if (!key || key.indexOf("user:") !== 0) return;
  delete AIMP_SKINS[key];
  try {
    const users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && "user:" + x.name !== key);
    localStorage.setItem("bait.musicSkins", JSON.stringify(users));
  } catch (e) {}
  if (aimpSkin === key) aimpSkinApply("aimpGreen", true);
  aimpSkinList();
  musicToast("Скин удалён", 1800);
}

async function aimpSkinLoadUser() {
  if (!window.bait || !window.bait.musicSkinPick) return;
  let r = null;
  try { r = await window.bait.musicSkinPick(); } catch (e) {}
  if (!r || !r.ok) {
    if (r && r.error && r.error !== "отменено") musicToast("Скин не загрузился: " + r.error, 2600);
    return;
  }
  const css = String(r.css || "").replace(/\.music-player-skin/g, "#musicPanel");
  if (!/--pl-/.test(css)) { musicToast("В файле нет переменных --pl-*", 2600); return; }
  const name = String(r.name || "скин").replace(/\.css$/i, "").slice(0, 40) || "скин";
  const key = "user:" + name;
  AIMP_SKINS[key] = { name: name, css: css, bg: aimpSkinCssVar(css, "--pl-bg") || "#141c26", accent: aimpSkinCssVar(css, "--pl-accent") || "#2ecc40" };
  try {
    let users = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]").filter((x) => x && x.name && x.css);
    users = users.filter((x) => x.name !== name);
    users.push({ name: name, css: css });
    localStorage.setItem("bait.musicSkins", JSON.stringify(users.slice(-20)));
  } catch (e) {}
  aimpSkinList();
  aimpSkinApply(key, true);
  aimpSkinCardsRender();
  musicToast("Скин применён: " + name, 2200);
}

function aimpSkinInit() {
  try {
    const u = JSON.parse(localStorage.getItem("bait.musicSkins") || "[]");
    if (Array.isArray(u)) {
      for (const x of u) {
        if (x && x.name && x.css && /--pl-/.test(x.css)) {
          const css = String(x.css).replace(/\.music-player-skin/g, "#musicPanel");
          AIMP_SKINS["user:" + String(x.name)] = { name: String(x.name), css: css, bg: aimpSkinCssVar(css, "--pl-bg") || "#141c26", accent: aimpSkinCssVar(css, "--pl-accent") || "#2ecc40" };
        }
      }
    }
  } catch (e) {}
  aimpSkinList();
  const apply = (key) => {
    if (!key || !AIMP_SKINS[key]) key = "aimpGreen";
    aimpSkinApply(key, false);
    aimpSkinList();
  };
  let p = null;
  try { p = window.bait.settingsGet(); } catch (e) {}
  if (p && p.then) p.then((s) => apply(s && s.musicSkin)).catch(() => apply("aimpGreen"));
  else apply("aimpGreen");
}

// ---------- воспроизведение ----------
let musicSeeking = false;

function aimpNowPaint() {
  const t = musicCur || musicLastTrack || null;
  const cover = document.getElementById("aimpCover");
  if (cover) cover.innerHTML = aimpIconSvg((t && Number(t.code)) || 0, true);
  const title = document.getElementById("aimpTitle");
  if (title) title.textContent = t ? t.title || "трек" : "трек не выбран";
  const artist = document.getElementById("aimpArtist");
  if (artist) artist.textContent = t ? musicArtistOf(t) : "";
  const fmt = document.getElementById("aimpFmt");
  if (fmt) fmt.textContent = t ? aimpFmtLine(t) : "MP3 44 кГц ~192 кбит/с Stereo";
  const st = document.getElementById("aimpStatus");
  if (st) st.textContent = musicPlaying ? "играет" : musicCur ? "пауза" : musicLastTrack ? "последняя" : "стоп";
  const sh = document.getElementById("aimpShuffle");
  if (sh) sh.classList.toggle("on", !!musicShuffle);
  const rp = document.getElementById("aimpRepeat");
  if (rp) {
    rp.textContent = musicRepeat === 1 ? "повтор: все" : musicRepeat === 2 ? "повтор: один" : "повтор: выкл";
    rp.classList.toggle("on", musicRepeat > 0);
  }
  const play = document.getElementById("aimpPlay");
  if (play) {
    play.textContent = musicPlaying ? "⏸" : "▶";
    play.classList.toggle("on", musicPlaying);
  }
  musicBtnEl.classList.toggle("on", musicPlaying);
  if (miniPlayerEl) {
    miniPlayerEl.classList.toggle("on", musicShown);
    if (miniNowEl) miniNowEl.textContent = t ? t.title || "трек" : "";
    if (miniSubEl) miniSubEl.textContent = t ? musicLineSub(t, musicPlaying, !musicCur && musicLastTrack ? "последняя" : "") : "";
    if (miniPlayEl) {
      miniPlayEl.textContent = musicPlaying ? "⏸" : "▶";
      miniPlayEl.classList.toggle("on", musicPlaying);
    }
  }
  try { aimpWavePaint(); } catch (e) {}
  if (musicPlaying) mediaActiveSync("music");
}

function aimpPaint() {
  aimpNowPaint();
}

function aimpWaveBars(name, n) {
  const h = aimpHash(name);
  const out = [];
  for (let i = 0; i < n; i++) {
    const hh = aimpHash(h + ":" + i + ":" + (name || ""));
    out.push(6 + (hh % 25));
  }
  return out;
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
  const cs = getComputedStyle(el);
  const accent = cs.getPropertyValue("--pl-accent").trim() || "#2ecc40";
  const dim = cs.getPropertyValue("--pl-wave-dim").trim() || "#1c2936";
  for (let i = 0; i < bars.length; i++) {
    const h = bars[i];
    const x = Math.round((i / bars.length) * 332) + 14;
    const y = 34 - h;
    const fill = (i / bars.length) * 100 <= pct ? accent : dim;
    svg += '<rect x="' + x + '" y="' + y + '" width="3" height="' + h + '" rx="1" fill="' + fill + '"/>';
  }
  svg += "</svg>";
  el.innerHTML = svg;
  const tl = document.getElementById("aimpTimeL");
  if (tl) tl.textContent = musicFmt(cur);
  const tr = document.getElementById("aimpTimeR");
  if (tr) tr.textContent = dur && cur < dur ? "осталось " + musicFmt(dur - cur) : "0:00";
}

function musicPaintTime() {
  const dur = Number.isFinite(musicAudio.duration) && musicAudio.duration > 0 ? musicAudio.duration : 0;
  const cur = Math.max(0, Number(musicAudio.currentTime) || 0);
  const pct = dur ? String(Math.round((Math.min(cur, dur) / dur) * 1000)) : "0";
  aimpWavePaint();
  if (miniSeekEl && !musicSeeking) miniSeekEl.value = pct;
  if (miniTimeEl) miniTimeEl.textContent = musicFmt(cur) + " / " + musicFmt(dur);
  if (miniLeftEl) miniLeftEl.textContent = dur && cur < dur ? "осталось " + musicFmt(dur - cur) : "";
}

function musicResetTime() {
  musicSeeking = false;
  if (miniSeekEl) miniSeekEl.value = "0";
  if (miniTimeEl) miniTimeEl.textContent = "0:00 / 0:00";
  if (miniLeftEl) miniLeftEl.textContent = "";
  const tl = document.getElementById("aimpTimeL");
  if (tl) tl.textContent = "0:00";
  const tr = document.getElementById("aimpTimeR");
  if (tr) tr.textContent = "0:00";
}

for (const el of [musicAudioEq, musicAudioDirect]) {
  el.addEventListener("timeupdate", musicPaintTime);
  el.addEventListener("loadedmetadata", musicPaintTime);
  el.addEventListener("durationchange", musicPaintTime);
  el.addEventListener("emptied", musicResetTime);
  el.addEventListener("ended", aimpOnEnded);
  el.addEventListener("error", () => {
    if (!musicCur || musicAudio !== el) return;
    musicToast("Не удалось включить: " + (musicCur.title || "трек"), 2600);
    musicPlaying = false;
    aimpPaint();
  });
}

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
musicBindSeek(miniSeekEl);

function aimpSeekPct(pct) {
  const dur = Number(musicAudio.duration);
  if (!Number.isFinite(dur) || dur <= 0) return;
  musicAudio.currentTime = (Math.max(0, Math.min(100, Number(pct) || 0)) / 100) * dur;
  musicPaintTime();
}

// где в списке лежит последний выбранный (игравший) трек: после «стоп» Play
// должен включать его, а не первый трек списка
function musicLastIndexIn(list) {
  const last = musicLastTrack;
  if (!Array.isArray(list) || !list.length || !last) return -1;
  const lastKey = last.path ? mpKey(last.path) : "";
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (!t) continue;
    if (lastKey && t.path && mpKey(t.path) === lastKey) return i;
    if (last.id && t.id && String(t.id) === String(last.id)) return i;
  }
  return -1;
}

function aimpPlayToggle() {
  if (musicPlaying) {
    musicAudio.pause();
    musicPlaying = false;
    aimpPaint();
    aimpPlRender();
    mediaActiveSync();
    return;
  }
  if (musicCur) {
    // пауза: продолжаем с того же места, а не заново
    if (musicAudio.src && musicAudio.paused && !musicAudio.ended) {
      try {
        eqResume();
        const p = musicAudio.play();
        if (p && p.catch) p.catch(() => { musicPlaying = false; aimpPaint(); });
      } catch (e) {}
      musicPlaying = true;
      aimpPaint();
      aimpPlRender();
      return;
    }
    musicPlayTrack(musicCur);
    return;
  }
  const vis = aimpPlVisible();
  if (musicSource === "local" && vis.length) {
    musicQueue = vis.slice();
    musicIdx = Math.max(0, musicLastIndexIn(vis));
    aimpSuggest = null;
    musicPlayTrack(musicQueue[musicIdx]);
    return;
  }
  if (musicQueue.length) {
    musicIdx = Math.max(0, musicLastIndexIn(musicQueue));
    musicPlayTrack(musicQueue[musicIdx]);
    return;
  }
  if (musicLastTrack && musicLastTrack.url) {
    musicPlayTrack(musicLastTrack);
    return;
  }
  const s = musicSource === "local" ? document.getElementById("plSearch") : musicSearchEl;
  if (s) s.focus();
}

// свободная музыка (http/https) играет отдельным элементом мимо эквалайзера:
// через Web Audio кросс-доменный поток без CORS даёт тишину (время идёт, звука нет)
function musicPickAudio(t) {
  const cross = /^https?:/i.test(String((t && t.url) || ""));
  const next = cross ? musicAudioDirect : musicAudioEq;
  if (musicAudio === next) return musicAudio;
  try {
    musicAudio.pause();
    musicAudio.removeAttribute("src");
    musicAudio.load();
  } catch (e) {}
  musicAudio = next;
  musicAudio.volume = radioIsDucked() ? Math.min(musicVolume, RADIO_DUCK_VOLUME) : musicVolume;
  return musicAudio;
}

function musicPlayTrack(t) {
  if (!t || !t.url) return;
  if (radioPlaying) radioStopNow(false);
  musicCur = t;
  musicPlaying = true;
  musicShown = true;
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
  if (aimpPlRememberLast !== false) {
    try { window.bait.settingsSet({ musicLast: musicLastTrack }); } catch (e) {}
  }
  musicResetTime();
  try {
    musicPickAudio(t);
    musicAudio.src = t.url;
    musicAudio.load();
    eqResume();
    const p = musicAudio.play();
    if (p && p.catch) p.catch(() => { musicPlaying = false; aimpPaint(); });
  } catch (e) {
    musicPlaying = false;
  }
  aimpPaint();
  aimpPlRender();
  aimpAutoScroll();
}

function musicStopNow() {
  try {
    musicAudio.pause();
    musicAudio.removeAttribute("src");
    musicAudio.load();
  } catch (e) {}
  musicPlaying = false;
  musicShown = false;
  musicCur = null;
  musicResetTime();
  aimpPaint();
  aimpPlRender();
  mediaActiveSync();
}

function musicStep(dir) {
  if (!musicQueue.length) {
    const vis = musicSource === "local" ? aimpPlVisible() : [];
    if (vis.length) {
      musicQueue = vis.slice();
      musicIdx = musicCur ? vis.findIndex((t) => aimpRowIsCurrent(t)) : -1;
      aimpSuggest = null;
    }
  }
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

function aimpOnEnded() {
  if (musicRepeat === 2 && musicCur) {
    try {
      musicAudio.currentTime = 0;
      const p = musicAudio.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
    return;
  }
  const hasNext = musicQueue.length > 0 && musicIdx >= 0 && musicIdx + 1 < musicQueue.length;
  if (hasNext) {
    musicIdx += 1;
    musicPlayTrack(musicQueue[musicIdx]);
    return;
  }
  if (musicRepeat === 1 && musicQueue.length) {
    musicIdx = 0;
    musicPlayTrack(musicQueue[0]);
    return;
  }
  musicPlaying = false;
  aimpPaint();
  aimpPlRender();
  mediaActiveSync();
}

function aimpToggleShuffle() {
  musicShuffle = !musicShuffle;
  try { window.bait.settingsSet({ musicShuffle: musicShuffle }); } catch (e) {}
  aimpPaint();
}

function aimpCycleRepeat() {
  musicRepeat = musicRepeat >= 2 ? 0 : musicRepeat + 1;
  try { window.bait.settingsSet({ musicRepeat: musicRepeat }); } catch (e) {}
  aimpPaint();
}

// ---------- свободная музыка ----------
function musicRenderList(el, tracks) {
  if (!el) return;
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
  aimpSuggest = null;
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

function musicTabPaint() {
  const local = musicSource === "local";
  if (musicTabFreeEl) musicTabFreeEl.classList.toggle("on", !local);
  if (musicTabLocalEl) musicTabLocalEl.classList.toggle("on", local);
  if (musicFreeBox) musicFreeBox.style.display = local ? "none" : "block";
  if (musicLocalBox) musicLocalBox.style.display = local ? "flex" : "none";
  aimpSetPanels();
}

function musicSetSource(src) {
  musicSource = src === "local" ? "local" : "free";
  musicTabPaint();
  try { window.bait.settingsSet({ musicSource: musicSource }); } catch (e) {}
  if (musicSource === "local") {
    if (!localAll.length) musicFindLocal(true);
    aimpPlTabsRender();
    aimpPlRender();
  }
}

async function musicFindLocal(silent) {
  let st = null;
  try { st = await window.bait.musicState(); } catch (e) {}
  if (st && st.dir && !st.dir.dir) {
    musicPaintDir(st.dir);
    if (!silent) musicToast("Сначала выбери папку с музыкой", 2600);
    return;
  }
  if (musicDirInfoEl) musicDirInfoEl.textContent = "читаю папку…";
  let r = null;
  try {
    r = await window.bait.musicSearch("local", "");
  } catch (e) {
    r = { ok: false, error: String(e.message || e) };
  }
  try { st = await window.bait.musicState(); } catch (e) {}
  if (st) musicPaintDir(st.dir);
  if (!r || !r.ok) {
    musicToast("Папка не прочиталась: " + ((r && r.error) || "ошибка"), 2600);
    return;
  }
  const found = r.tracks || [];
  localAll = found.slice();
  for (const t of localAll) aimpCacheTrack(t);
  if (!found.length) musicToast("В папке нет музыкальных файлов", 2600);
  if (!musicQueue.length) {
    const list = aimpPlVisible();
    musicQueue = list.slice();
    musicIdx = musicCur ? list.findIndex((t) => aimpRowIsCurrent(t)) : -1;
  }
  aimpPlTabsRender();
  aimpPlRender();
}

// ---------- настройки плеера ----------
function aimpEqLabel(id, label, id2, extra) {
  return "";
}

function aimpSettingsSection(sec) {
  const nav = document.getElementById("aimpSections");
  if (nav) {
    for (const li of nav.querySelectorAll("li")) li.classList.toggle("on", li.dataset.sec === sec);
  }
  const content = document.getElementById("aimpSecContent");
  if (content) {
    for (const d of content.querySelectorAll(".aimp-sec")) d.classList.toggle("on", d.dataset.secTag === sec);
  }
}

function aimpSetPanels() {
  const eq = document.getElementById("plEqBox");
  if (eq) eq.classList.toggle("hidden", !aimpEqOpen);
  const lbox = document.getElementById("musicLocalBox");
  if (lbox) lbox.classList.toggle("pl-list-hidden", !aimpListOpen);
  const be = document.getElementById("plEqToggle");
  if (be) be.classList.toggle("on", !!aimpEqOpen);
  const bl = document.getElementById("plListToggle");
  if (bl) bl.classList.toggle("on", !!aimpListOpen);
}

function aimpSettingsFill() {
  const chk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
  const val = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  chk("plClickPlayChk", aimpPlClickPlay);
  chk("plRememberLastChk", aimpPlRememberLast);
  const pct = String(Math.round(musicVolume * 100));
  val("setMusicVolume", pct);
  const svv = document.getElementById("setMusicVolumeVal");
  if (svv) svv.textContent = pct;
  chk("plNumbersChk", aimpPlNumbersOn);
  chk("plDurationsChk", aimpPlDurationsOn);
  chk("plCounterChk", aimpPlCounterOn);
  val("plSortBySel", aimpPlSortBy);
  val("plSortDirSel", aimpPlSortDir);
  chk("playerEqOpenChk", aimpEqOpen);
  chk("playerListOpenChk", aimpListOpen);
  aimpSkinList();
  aimpSkinCardsRender();
  aimpSettingsSection("player");
}

function aimpSettingsOpen() {
  aimpSettingsFill();
  const m = document.getElementById("aimpSettings");
  if (m) m.classList.add("on");
}

function aimpSettingsClose() {
  const m = document.getElementById("aimpSettings");
  if (m) m.classList.remove("on");
}

function aimpSettingsApply() {
  const chk = (id, def) => { const el = document.getElementById(id); return el ? !!el.checked : def; };
  const val = (id, def) => { const el = document.getElementById(id); return el ? el.value : def; };
  aimpPlClickPlay = chk("plClickPlayChk", aimpPlClickPlay);
  aimpPlRememberLast = chk("plRememberLastChk", aimpPlRememberLast);
  aimpPlNumbersOn = chk("plNumbersChk", aimpPlNumbersOn);
  aimpPlDurationsOn = chk("plDurationsChk", aimpPlDurationsOn);
  aimpPlCounterOn = chk("plCounterChk", aimpPlCounterOn);
  const by = val("plSortBySel", aimpPlSortBy);
  const dir = val("plSortDirSel", aimpPlSortDir);
  aimpPlSortBy = by || "default";
  aimpPlSortDir = dir === "desc" ? "desc" : "asc";
  aimpEqOpen = chk("playerEqOpenChk", aimpEqOpen);
  aimpListOpen = chk("playerListOpenChk", aimpListOpen);
  const volEl = document.getElementById("setMusicVolume");
  if (volEl) musicSetVolume(Number(volEl.value) / 100, false);
  aimpSetPanels();
  try {
    window.bait.settingsSet({
      plClickPlay: aimpPlClickPlay,
      plRememberLast: aimpPlRememberLast,
      plNumbers: aimpPlNumbersOn,
      plDurations: aimpPlDurationsOn,
      plCounter: aimpPlCounterOn,
      plSortBy: aimpPlSortBy,
      plSortDir: aimpPlSortDir,
      playerEqOpen: aimpEqOpen,
      playerListOpen: aimpListOpen,
      musicVolume: musicVolume,
    });
  } catch (e) {}
  aimpPlRender();
}

function aimpSettingsOk() {
  aimpSettingsApply();
  aimpSettingsClose();
}

// ---------- загрузка состояния музыки ----------
async function musicLoadState() {
  try {
    const s = await window.bait.settingsGet();
    if (s) {
      musicSource = s.musicSource === "local" ? "local" : "free";
      const v = Number(s.musicVolume);
      musicSetVolume(Number.isFinite(v) ? v : 0.8, false);
      if (Number.isFinite(Number(s.musicPanelW))) musicPanelW = Math.max(300, Math.min(1200, Math.round(Number(s.musicPanelW))));
      if (Number.isFinite(Number(s.musicPanelH))) musicPanelH = Math.max(0, Math.round(Number(s.musicPanelH)));
      musicPanelAdapt();
      if (typeof s.musicShuffle === "boolean") musicShuffle = s.musicShuffle;
      if (Number.isFinite(Number(s.musicRepeat))) musicRepeat = Math.max(0, Math.min(2, Number(s.musicRepeat)));
      playlists = Array.isArray(s.playlists)
        ? s.playlists
            .filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.tracks))
            .map((p) => ({ id: p.id, name: p.name.slice(0, 40), tracks: p.tracks.filter((x) => typeof x === "string") }))
            .slice(0, 100)
        : [];
      plActive = typeof s.playlistActive === "string" ? s.playlistActive : "";
      if (!plActiveObj()) plActive = "";
      extraTracks = Array.isArray(s.extraTracks) ? s.extraTracks.filter((t) => t && t.path) : [];
      hiddenTracks = Array.isArray(s.hiddenTracks) ? s.hiddenTracks.filter((p) => typeof p === "string") : [];
      localOrder = Array.isArray(s.localOrder) ? s.localOrder.filter((p) => typeof p === "string") : [];
      for (const t of extraTracks) aimpCacheTrack(t);
      if (typeof s.plClickPlay === "boolean") aimpPlClickPlay = s.plClickPlay;
      if (typeof s.plRememberLast === "boolean") aimpPlRememberLast = s.plRememberLast;
      if (typeof s.plNumbers === "boolean") aimpPlNumbersOn = s.plNumbers;
      if (typeof s.plDurations === "boolean") aimpPlDurationsOn = s.plDurations;
      if (typeof s.plCounter === "boolean") aimpPlCounterOn = s.plCounter;
      if (typeof s.plSortBy === "string" && s.plSortBy) aimpPlSortBy = s.plSortBy;
      if (s.plSortDir === "desc") aimpPlSortDir = "desc";
      else if (s.plSortDir === "asc") aimpPlSortDir = "asc";
      if (typeof s.playerEqOpen === "boolean") aimpEqOpen = s.playerEqOpen;
      if (typeof s.playerListOpen === "boolean") aimpListOpen = s.playerListOpen;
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
  aimpSetPanels();
  aimpPlTabsRender();
  aimpPlRender();
  musicTabPaint();
  aimpPaint();
  musicLoaded = true;
}

function musicCloseOthers() {
  for (const id of ["voicePanel", "radioPanel", "foodPanel", "histPanel"]) {
    const p = document.getElementById(id);
    if (p) p.classList.remove("on");
  }
}

// ---------- размеры плеера: ширина (левая грань) и высота (нижняя грань) ----------
// окно Байта сузили - панель сама ужимается, не накрывает поле ввода и не обрезает кнопки
let musicPanelW = 600;
let musicPanelH = 0; // 0 - размер по умолчанию

function musicPanelAvailH() {
  const top = musicPanel ? musicPanel.getBoundingClientRect().top : 52;
  // нижний предел - строка ввода запроса, а не весь подвал: иначе при запущенном
  // треке (в подвале появляется мини-плеер) окно плеера нельзя было удлинить
  const inp = document.getElementById("input");
  const f = document.querySelector("footer");
  const limitTop = inp
    ? inp.getBoundingClientRect().top
    : f
      ? f.getBoundingClientRect().top
      : window.innerHeight;
  return Math.max(240, Math.floor(limitTop - top - 10));
}

function musicPanelAdapt() {
  if (!musicPanel) return;
  const maxW = Math.max(300, Math.floor(window.innerWidth - 36));
  const w = Math.max(300, Math.min(Math.round(musicPanelW || 600), maxW));
  const maxH = musicPanelAvailH();
  const h = Math.max(220, Math.min(Math.round(musicPanelH || Math.min(maxH, 640)), maxH));
  musicPanel.style.width = w + "px";
  musicPanel.style.height = h + "px";
  musicPanel.style.maxHeight = maxH + "px";
  musicPanel.classList.toggle("narrow", w < 470);
}

function musicPanelBindGrip(el, mode) {
  if (!el) return;
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const r = musicPanel.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const sw = r.width;
    const sh = r.height;
    el.classList.add("on");
    try { el.setPointerCapture(e.pointerId); } catch (er) {}
    const move = (ev) => {
      if (mode === "w") {
        // панель прижата к правому краю: тянем влево - шире, вправо - уже
        const w = Math.max(300, Math.min(sw + (sx - ev.clientX), window.innerWidth - 36));
        musicPanelW = Math.round(w);
      } else {
        const h = Math.max(220, Math.min(sh + (ev.clientY - sy), musicPanelAvailH()));
        musicPanelH = Math.round(h);
      }
      musicPanelAdapt();
    };
    const up = () => {
      el.classList.remove("on");
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      try { window.bait.settingsSet({ musicPanelW: musicPanelW, musicPanelH: musicPanelH }); } catch (er) {}
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
}

window.addEventListener("resize", () => {
  if (musicPanel && musicPanel.classList.contains("on")) musicPanelAdapt();
});
const musicFooterEl = document.querySelector("footer");
if (musicFooterEl && window.ResizeObserver) {
  try {
    new ResizeObserver(() => {
      if (musicPanel && musicPanel.classList.contains("on")) musicPanelAdapt();
    }).observe(musicFooterEl);
  } catch (e) {}
}

async function musicOpen() {
  musicCloseOthers();
  musicPanel.classList.add("on");
  musicPanelAdapt();
  if (!musicLoaded) await musicLoadState();
  musicTabPaint();
  aimpSetPanels();
  aimpPlTabsRender();
  aimpPlRender();
  aimpSkyRedraw();
  if (musicSource === "local" && !localAll.length) musicFindLocal(true);
}

function aimpSkyRedraw() {
  try { aimpWavePaint(); } catch (e) {}
  try { aimpPaint(); } catch (e) {}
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
      for (const t of list) {
        if (!t || !t.path) continue;
        aimpCacheTrack(t);
        const k = mpKey(t.path);
        const known = localAll.some((x) => x && mpKey(x.path) === k) || extraTracks.some((x) => x && mpKey(x.path) === k) || (plActiveObj() && plActiveObj().tracks.some((p) => mpKey(p) === k));
        if (!known) { extraTracks.push(t); aimpSaveTracks(); }
      }
      aimpPlTabsRender();
      aimpPlRender();
    } else {
      if (musicSource !== "free") musicSetSource("free");
      musicRenderList(musicListEl, list);
    }
    aimpSuggest = null;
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
    musicQueue = list.slice();
    musicIdx = -1;
    if (musicSource === "local") {
      aimpSuggest = list.slice();
      aimpPlTabsRender();
      aimpPlRender();
    } else {
      musicRenderList(musicListEl, list);
    }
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
    if (!musicPlaying && musicCur) aimpPlayToggle();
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

function aimpInit() {
  aimpSkinInit();
  aimpSetPanels();
  aimpPlTabsRender();
  aimpPlRender();
  aimpPaint();
}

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
      b.Q.value = 1.4;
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
  // авто-запас громкости (preamp): считаем общую АЧХ всех полос и опускаем вход,
  // чтобы подъём низов/верхов не упирался в 0 дБ и не давал хрип и «захлёбывание»
  let head = 1;
  const first = eqSources.values().next().value;
  if (eqOn && first && eqCtx) {
    try {
      const freqs = new Float32Array(200);
      for (let i = 0; i < freqs.length; i++) freqs[i] = 20 * Math.pow(1000, i / (freqs.length - 1));
      const mags = new Float32Array(freqs.length);
      const phases = new Float32Array(freqs.length);
      const total = new Float32Array(freqs.length).fill(1);
      for (const n of first.nodes) {
        n.getFrequencyResponse(freqs, mags, phases);
        for (let i = 0; i < total.length; i++) total[i] *= mags[i];
      }
      let mx = 0;
      for (let i = 0; i < total.length; i++) if (total[i] > mx) mx = total[i];
      if (mx > 1) head = 0.95 / mx;
    } catch (e) {
      head = 0.5;
    }
  }
  for (const rec of eqSources.values()) {
    if (rec.pre) rec.pre.gain.value = head;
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
  eqEnsure(musicAudioEq);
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

// ---------- привязки плеера ----------
musicBtnEl.onclick = async () => {
  if (musicPanel.classList.contains("on")) {
    musicPanel.classList.remove("on");
    return;
  }
  await musicOpen();
};

musicTabFreeEl.onclick = () => musicSetSource("free");
musicTabLocalEl.onclick = () => musicSetSource("local");
musicFindBtn.onclick = () => musicFindFree();
musicSearchEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") musicFindFree();
});
musicRecBtn.onclick = () => musicToggleRec();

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
  } else if (r && r.error && r.error !== "отменено") {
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

const $el = (id) => document.getElementById(id);

// кнопки AIMP-блока
$el("aimpShuffle").onclick = () => aimpToggleShuffle();
$el("aimpPrev").onclick = () => musicStep(-1);
$el("aimpPlay").onclick = () => aimpPlayToggle();
$el("aimpStop").onclick = () => musicStopNow();
musicPanelBindGrip($el("plGripW"), "w");
musicPanelBindGrip($el("plGripH"), "h");
$el("aimpNext").onclick = () => musicStep(1);
$el("aimpRepeat").onclick = () => aimpCycleRepeat();
const aimpCoverEl = $el("aimpCover");
if (aimpCoverEl) aimpCoverEl.onclick = () => aimpPlayToggle();

// волна - перемотка по нажатию и перетаскиванию (с первого раза, даже пока волна перерисовывается)
const aimpWaveEl = $el("aimpWave");
if (aimpWaveEl) {
  let waveDrag = false;
  const waveSeekAt = (clientX) => {
    const r = aimpWaveEl.getBoundingClientRect();
    if (!r.width) return;
    const pct = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    aimpSeekPct(pct);
  };
  aimpWaveEl.addEventListener("pointerdown", (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    waveDrag = true;
    try { aimpWaveEl.setPointerCapture(e.pointerId); } catch (er) {}
    waveSeekAt(e.clientX);
    e.preventDefault();
  });
  aimpWaveEl.addEventListener("pointermove", (e) => {
    if (waveDrag) waveSeekAt(e.clientX);
  });
  const waveEnd = (e) => {
    if (!waveDrag) return;
    waveDrag = false;
    try { aimpWaveEl.releasePointerCapture(e.pointerId); } catch (er) {}
  };
  aimpWaveEl.addEventListener("pointerup", waveEnd);
  aimpWaveEl.addEventListener("pointercancel", waveEnd);
}

// громкость в панели
const aimpVolEl = $el("aimpVol");
if (aimpVolEl) {
  aimpVolEl.oninput = () => musicSetVolume(Number(aimpVolEl.value) / 100, false);
  aimpVolEl.onchange = () => { try { window.bait.settingsSet({ musicVolume: musicVolume }); } catch (e) {} };
  bindVolumeWheel(aimpVolEl, () => musicVolume, (v) => musicSetVolume(v, true));
}

// эквалайзер и плейлист: показать/скрыть
const plEqToggleEl = $el("plEqToggle");
if (plEqToggleEl) plEqToggleEl.onclick = () => {
  aimpEqOpen = !aimpEqOpen;
  aimpSetPanels();
  try { window.bait.settingsSet({ playerEqOpen: aimpEqOpen }); } catch (e) {}
};
const plListToggleEl = $el("plListToggle");
if (plListToggleEl) plListToggleEl.onclick = () => {
  aimpListOpen = !aimpListOpen;
  aimpSetPanels();
  try { window.bait.settingsSet({ playerListOpen: aimpListOpen }); } catch (e) {}
};

// скины
for (const id of ["aimpSkinSel", "aimpSkinSel2"]) {
  const sel = $el(id);
  if (sel) sel.onchange = () => { aimpSkinApply(sel.value, true); aimpSkinCardsRender(); };
}
const pick1 = $el("aimpSkinPick");
if (pick1) pick1.onclick = () => aimpSkinLoadUser();
const pick2 = $el("aimpSkinPick2");
if (pick2) pick2.onclick = () => aimpSkinLoadUser();

// настройки плеера
$el("aimpGear").onclick = () => aimpSettingsOpen();
$el("aimpSettingsClose").onclick = () => aimpSettingsClose();
$el("aimpSettingsCancel").onclick = () => aimpSettingsClose();
$el("aimpSettingsApply").onclick = () => aimpSettingsApply();
$el("aimpSettingsOk").onclick = () => aimpSettingsOk();
const aimpNav = $el("aimpSections");
if (aimpNav) {
  for (const li of aimpNav.querySelectorAll("li")) li.onclick = () => aimpSettingsSection(li.dataset.sec);
}
const setVolEl = $el("setMusicVolume");
if (setVolEl) setVolEl.oninput = () => musicSetVolume(Number(setVolEl.value) / 100, false);

// панель инструментов плейлиста
const plAddBtn = $el("plAddBtn");
if (plAddBtn) plAddBtn.onclick = () => plMenuShow(plAddBtn, [
  { label: "Добавить файлы…", fn: () => aimpPickFiles() },
  { label: "Добавить папку…", fn: () => aimpPickFolder() },
  "-",
  { label: "Все треки из папки музыки", fn: () => aimpPlAddAllLocal() },
]);

const plMinusBtn = $el("plMinusBtn");
if (plMinusBtn) plMinusBtn.onclick = () => plMenuShow(plMinusBtn, [
  { label: "Убрать выбранный трек", fn: () => aimpPlRemoveSel() },
  { label: "Очистить список…", fn: () => aimpPlClear() },
]);

const plMoreBtn = $el("plMoreBtn");
if (plMoreBtn) plMoreBtn.onclick = () => plMenuShow(plMoreBtn, [
  { label: "Сведения о плейлисте", fn: () => aimpPlInfoShow() },
  { label: "Информация о треке", fn: () => aimpPlTrackInfo() },
  "-",
  { label: "Показать/скрыть эквалайзер", fn: () => { aimpEqOpen = !aimpEqOpen; aimpSetPanels(); try { window.bait.settingsSet({ playerEqOpen: aimpEqOpen }); } catch (e) {} } },
  { label: "Показать/скрыть плейлист", fn: () => { aimpListOpen = !aimpListOpen; aimpSetPanels(); try { window.bait.settingsSet({ playerListOpen: aimpListOpen }); } catch (e) {} } },
  { label: "Настройки плеера…", fn: () => aimpSettingsOpen() },
]);

const plSortBtn = $el("plSortBtn");
if (plSortBtn) plSortBtn.onclick = () => {
  const mk = (label, by, dir) => ({ label: label, on: aimpPlSortBy === by && aimpPlSortDir === dir, fn: () => aimpPlSortApply(by, dir) });
  plMenuShow(plSortBtn, [
    { label: "По умолчанию", on: aimpPlSortBy === "default", fn: () => aimpPlSortApply("default", "asc") },
    "-",
    mk("Название: А-Я", "title", "asc"),
    mk("Название: Я-А", "title", "desc"),
    mk("Исполнитель: А-Я", "artist", "asc"),
    mk("Исполнитель: Я-А", "artist", "desc"),
    mk("Длительность: по возрастанию", "duration", "asc"),
    mk("Длительность: по убыванию", "duration", "desc"),
    mk("Путь: А-Я", "path", "asc"),
    mk("Путь: Я-А", "path", "desc"),
  ]);
};

const plLupaBtn = $el("plLupaBtn");
const plAdvRow = $el("plAdvSearch");
if (plLupaBtn) plLupaBtn.onclick = () => {
  if (!plAdvRow) return;
  const open = plAdvRow.style.display === "none";
  plAdvRow.style.display = open ? "flex" : "none";
  plLupaBtn.classList.toggle("on", open);
  if (!open) aimpPlAdvReset();
};

const plSearchEl = $el("plSearch");
if (plSearchEl) plSearchEl.addEventListener("input", aimpPlSearchChanged);
for (const id of ["advTitle", "advArtist", "advAlbum"]) {
  const inp = $el(id);
  if (inp) inp.addEventListener("input", aimpPlAdvChanged);
}
const advGo = $el("advSearchGo");
if (advGo) advGo.onclick = () => aimpPlAdvChanged();
const advReset = $el("advSearchReset");
if (advReset) advReset.onclick = () => aimpPlAdvReset();

const plFileBtn = $el("plFileBtn");
if (plFileBtn) plFileBtn.onclick = () => {
  const cur = plActiveObj();
  const items = [
    { label: "Новый плейлист…", fn: () => aimpPlModal("Новый плейлист", "", (name) => aimpPlNew(name)) },
  ];
  if (cur) {
    items.push({ label: "Переименовать…", fn: () => aimpPlRename(cur.id) });
    items.push({ label: "Дублировать", fn: () => aimpPlDup(cur.id) });
    items.push({ label: "Удалить плейлист…", fn: () => aimpPlAskDelete(cur.id) });
  }
  items.push("-");
  items.push({ label: "Экспорт в .m3u", fn: () => aimpPlExportM3u() });
  items.push({ label: "Импорт .m3u…", fn: () => aimpPlImportM3u() });
  items.push("-");
  items.push({ label: "Сведения о плейлисте", fn: () => aimpPlInfoShow() });
  plMenuShow(plFileBtn, items);
};

const plTabNewEl = $el("plTabNew");
if (plTabNewEl) plTabNewEl.onclick = () => aimpPlModal("Новый плейлист", "", (name) => aimpPlNew(name));

// модалки плеера
const plModalInputEl = $el("plModalInput");
$el("plModalOk").onclick = () => aimpPlModalOk();
$el("plModalCancel").onclick = () => aimpPlModalClose();
$el("plModalClose").onclick = () => aimpPlModalClose();
if (plModalInputEl) plModalInputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") aimpPlModalOk();
});
$el("plConfirmYes").onclick = () => aimpPlConfirmYes();
$el("plConfirmNo").onclick = () => aimpPlConfirmClose();
$el("plConfirmClose").onclick = () => aimpPlConfirmClose();
$el("plInfoClose").onclick = () => aimpPlInfoClose();
$el("plInfoClose2").onclick = () => aimpPlInfoClose();

// мини-плеер над чатом
document.getElementById("miniPrev").onclick = () => musicStep(-1);
document.getElementById("miniPlay").onclick = () => aimpPlayToggle();
document.getElementById("miniStop").onclick = () => musicStopNow();
document.getElementById("miniNext").onclick = () => musicStep(1);
miniRecEl.onclick = () => musicToggleRec();
miniVolEl.oninput = () => musicSetVolume(Number(miniVolEl.value) / 100, false);
miniVolEl.onchange = () => { try { window.bait.settingsSet({ musicVolume: musicVolume }); } catch (e) {} };
document.getElementById("miniVolDown").onclick = () => musicSetVolume(musicVolume - 0.1, true);
document.getElementById("miniVolUp").onclick = () => musicSetVolume(musicVolume + 0.1, true);
bindVolumeWheel(miniVolEl, () => musicVolume, (v) => musicSetVolume(v, true));

// перетаскивание файлов в плейлист
aimpWireDrop();

document.addEventListener("mousedown", (e) => {
  if (!musicPanel.classList.contains("on")) return;
  if (musicPanel.contains(e.target) || musicBtnEl.contains(e.target)) return;
  if (e.target && e.target.closest && e.target.closest("#plModal, #plConfirm, #plInfoModal, #aimpSettings, #plMenu")) return;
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


