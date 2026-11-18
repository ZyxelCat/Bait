// sessions.js — сохранение разговоров Байта между запусками.
// Один файл data\sessions.json: список сессий, у каждой полная history агента.
const fs = require("fs");
const path = require("path");

const MAX_SESSIONS = 40;
const MAX_MESSAGES = 240;

function titleFrom(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t) return "новая беседа";
  return t.length > 40 ? t.slice(0, 40).trim() + "…" : t;
}

function create(file) {
  let data = { currentId: null, sessions: [] };

  function load() {
    try {
      const raw = fs.readFileSync(file, "utf8");
      const j = JSON.parse(raw);
      if (j && Array.isArray(j.sessions)) {
        data.sessions = j.sessions.filter((s) => s && typeof s.id === "string" && Array.isArray(s.messages));
        data.currentId = typeof j.currentId === "string" ? j.currentId : null;
      }
    } catch {
      data = { currentId: null, sessions: [] };
    }
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data), "utf8");
    } catch {
      // молча: память не должна ломать работу приложения
    }
  }

  function newId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  }

  function find(id) {
    return data.sessions.find((s) => s.id === id) || null;
  }

  /** Текущая сессия; создаётся при первом обращении. */
  function current() {
    let s = find(data.currentId);
    if (!s) {
      s = { id: newId(), title: "новая беседа", updated: Date.now(), messages: [] };
      data.sessions.unshift(s);
      data.currentId = s.id;
      trim();
      save();
    }
    return s;
  }

  function trim() {
    data.sessions.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if (data.sessions.length > MAX_SESSIONS) data.sessions.length = MAX_SESSIONS;
  }

  /** Добавить сообщение в текущую сессию. */
  function add(role, content) {
    if (!content) return;
    const s = current();
    s.messages.push({ role, content });
    if (s.messages.length > MAX_MESSAGES) s.messages = s.messages.slice(-MAX_MESSAGES);
    if (!s.touched && role === "user") {
      s.title = titleFrom(content);
      s.touched = true;
    }
    s.updated = Date.now();
    trim();
    save();
  }

  /** Отметить, что пользователь начал беседу (заголовок), не добавляя сообщение. */
  function noteUser(text) {
    const s = current();
    if (!s.touched) {
      s.title = titleFrom(text);
      s.touched = true;
    }
    s.updated = Date.now();
    trim();
    save();
  }

  /** Заменить всю history текущей сессии (агент возвращает её после инструментов). */
  function setHistory(history) {
    const s = current();
    s.messages = Array.isArray(history) ? history.slice(-MAX_MESSAGES) : [];
    s.updated = Date.now();
    trim();
    save();
  }

  function list() {
    return data.sessions.map((s) => ({
      id: s.id,
      title: s.title,
      updated: s.updated || 0,
      count: s.messages.filter((m) => m.role === "user" || (m.role === "assistant" && m.content)).length,
    }));
  }

  function history(id) {
    const s = find(id);
    return s ? s.messages : [];
  }

  function open(id) {
    if (!find(id)) return [];
    data.currentId = id;
    save();
    return find(id).messages;
  }

  function startNew() {
    const s = { id: newId(), title: "новая беседа", updated: Date.now(), messages: [] };
    data.sessions.unshift(s);
    data.currentId = s.id;
    trim();
    save();
    return s.id;
  }

  function remove(id) {
    data.sessions = data.sessions.filter((s) => s.id !== id);
    if (data.currentId === id) data.currentId = null;
    trim();
    save();
  }

  /** Видимые в чате сообщения (без системных и служебных). */
  function visible(messages) {
    const out = [];
    for (const m of messages || []) {
      if (!m || !m.content) continue;
      if (m.role === "user") out.push({ role: "user", text: m.content });
      else if (m.role === "assistant" && !m.tool_calls) out.push({ role: "bot", text: m.content });
    }
    return out;
  }

  load();
  return { load, save, current, add, noteUser, setHistory, list, history, open, startNew, remove, visible };
}

module.exports = { create, titleFrom };
