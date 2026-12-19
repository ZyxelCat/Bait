// ollama-tools-proxy.mjs
// Прокси для opencode: принимает OpenAI-запросы (/v1/chat/completions) и, если есть tools,
// переводит их в нативный Ollama API (/api/chat), где локальная модель реально вызывает инструменты.
//
// Зачем: Ollama не поддерживает tools через /v1.
// Под слабую 1.7b:
//  - think:false (с think модель не вызывает инструменты)
//  - system от opencode (~9k токенов) заменяется коротким
//  - tool_calls в истории -> arguments объектом (строка даёт 400)
//  - JSON-вызов в тексте -> tool_call
//  - до 3 попыток, если задача про файл, а вызова нет
//
// Запуск: node ollama-tools-proxy.mjs   (127.0.0.1:11436)

import http from "node:http"
import { appendFileSync, renameSync, statSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const PORT = Number(process.env.OLLAMA_PROXY_PORT || 11436)
const OLLAMA = process.env.OLLAMA_BASE || "http://127.0.0.1:11435"
// "ollama" — старый движок (нативный /api/chat), "llamacpp" — llama-server (/v1/chat/completions)
const ENGINE = String(process.env.BAIT_ENGINE || "ollama").toLowerCase()
const LOG = join(tmpdir(), "opencode", "ollama-proxy.log")

function log(line) {
  try {
    if (String(process.env.BAIT_PROXY_LOG || "") === "0") return // #57 DeepSeek 09:43: лог выключен
    const st = statSync(LOG)
    if (st.size > 10 * 1024 * 1024) { try { unlinkSync(LOG + ".1") } catch {} ; renameSync(LOG, LOG + ".1") } // ротация >10МБ -> <log>.1 (старый .1 перезаписан), путь/имя не меняем
    appendFileSync(LOG, new Date().toISOString() + " " + line + "\n")
  } catch {}
}

const COMPACT_SYSTEM =
  "Ты — Байт, локальный помощник на компьютере пользователя. Отвечай ТОЛЬКО по-русски, обычным текстом. Тебя зовут Байт. " +
  "ВАЖНО: если пользователь просит создать или прочитать файл (Word, документ, Excel, таблицу) — СРАЗУ вызывай подходящий инструмент и передавай в него данные из запроса. " +
  "НЕ пиши фразы «создам», «создаст документ», «сейчас сделаю» — вместо этого вызывай инструмент. " +
  "На обычные вопросы отвечай коротко, 1–3 предложения. Не выдумывай факты и данные, которых нет в запросе. " +
  "На простой вопрос (цвет, число, факт, кто ты) отвечай сразу своими общими знаниями — инструменты для этого не нужны, " +
  "и не пиши «нет информации в предоставленных данных»."

// без примера 1.7b почти никогда не вызывает инструмент (проверено: 0/4), с примером — 4/4
const EXAMPLE_DOC =
  ' Например, на запрос «сделай документ Word с текстом — привет» нужно вызвать инструмент univer-doc с аргументами {"name": "Документ", "text": "привет"}. Текст бери из запроса пользователя, а не из примера.'
const EXAMPLE_SHEET =
  ' Например, на запрос «сделай таблицу: товар и цена, три строки» нужно вызвать инструмент univer-sheet с аргументами {"name": "Таблица", "headers": ["товар", "цена"], "rows": [["хлеб", "50"], ["молоко", "70"], ["сыр", "300"]]}. Данные бери из запроса пользователя, а не из примера.'
const EXAMPLE_PRICE =
  ' Например, на запрос «какой сейчас курс биткоина» нужно вызвать инструмент crypto-prices с аргументами {"coins": ["bitcoin"]}. Не отвечай названием инструмента текстом — именно вызывай его.'
const EXAMPLE_NEWS =
  ' Например, на запрос «какие новости крипты» нужно вызвать инструмент crypto-news с аргументами {"limit": 10}. Когда инструмент вернул новости — перескажи их ПО-РУССКИ своими словами, каждый пункт 1-2 предложения, всего 9-10 пунктов (не сокращай), и в конце каждого пункта оставь ссылку в скобках. Английские заголовки переводи на русский.'
const EXAMPLE_SEARCH =
  ' Например, на запрос «найди в памяти про голос» нужно вызвать инструмент bite-search с аргументами {"query": "голос микрофон"}. Сначала найди строки, потом отвечай по найденному; не пересказывай по догадке.'

// Когда инструменты вообще нужны. Иначе 1.7b на любой вопрос («какого цвета крокодил?»)
// пытается вызвать инструмент, а получив пустой результат пишет «нет информации в предоставленных данных».
const TOOL_HINTS =
  /(созда|сдела|сформир|состав|напиши|запиши|экспорт|сохрани|word|документ|excel|таблиц|xlsx|docx|csv|прочи|прочти|открой|отчет|отчёт|файл|курс|цен[аыу]|стоимост|стоит|котиров|битко|bitcoin|btc|eth|ethereum|solana|bnb|ton|крипт|монет|коин|новост|помн|вспомн|раньше|ранее|напомн|как мы|припоми|голосом|озвуч|вслух|найди в памяти|поищи в памяти|что в памяти|где написано|где лежит|где хранится)/i

function lastUserText(list) {
  for (let i = (list || []).length - 1; i >= 0; i--) {
    const m = list[i]
    if (m && m.role === "user") return textOf(m)
  }
  return ""
}

function needsTools(list) {
  return TOOL_HINTS.test(lastUserText(list))
}

function textOf(m) {
  if (!m) return ""
  if (typeof m.content === "string") return m.content
  if (Array.isArray(m.content)) return m.content.map((p) => p.text || "").join("")
  return ""
}

const MAX_BODY_BYTES = 5 * 1024 * 1024

function readBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    const chunks = []
    let total = 0
    let tooLarge = false
    req.on("data", (c) => {
      total += c.length
      if (!tooLarge && total > maxBytes) {
        tooLarge = true
        // перестали копить чанки; сливаем остальное (дренаж без паузы не рвёт сокет) и
        // resolve(null) сразу не делаем — дожидаемся 'end', чтобы клиент успел прочитать 413.
        return
      }
      if (!tooLarge) chunks.push(c)
    })
    req.on("end", () => resolve(tooLarge ? null : Buffer.concat(chunks).toString("utf8")))
    req.on("error", () => resolve(null))
  })
}

function sse(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`)
}

function chunk(delta, finish = null) {
  return {
    id: "chatcmpl-proxy",
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model: "ollama-proxy",
    choices: [{ index: 0, delta, finish_reason: finish }],
  }
}

function toOllamaMessages(list, tools) {
  const names = (tools || []).map((x) => normName(x.function && x.function.name))
  let sys = COMPACT_SYSTEM
  if (names.includes("doc")) sys += EXAMPLE_DOC
  if (names.includes("sheet")) sys += EXAMPLE_SHEET
  if (names.includes("cryptoprices")) sys += EXAMPLE_PRICE
  if (names.includes("cryptonews")) sys += EXAMPLE_NEWS
  if (names.includes("bitesearch")) sys += EXAMPLE_SEARCH
  const out = []
  for (const m of list || []) {
    const content = textOf(m)
    if (m.role === "system") continue
    if (m.role === "tool") {
      out.push({ role: "tool", content })
      continue
    }
    const msg = { role: m.role, content }
    if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
      msg.tool_calls = m.tool_calls.map((tc) => {
        const fn = tc.function || {}
        let args = fn.arguments
        if (typeof args === "string") {
          try {
            args = JSON.parse(args)
          } catch {
            args = {}
          }
        }
        return { id: tc.id || "call_prev", type: "function", function: { name: fn.name, arguments: args || {} } }
      })
    }
    out.push(msg)
  }
  out.unshift({ role: "system", content: sys })
  return out
}

function normName(n) {
  const s = String(n || "").toLowerCase().replace(/[_\-\s]/g, "")
  if (s.includes("sheet") || s.includes("excel") || s.includes("xlsx")) return "sheet"
  if (s.includes("doc")) return "doc"
  return s
}

function parseTextCall(content, tools) {
  let t = String(content || "").trim()
  // 1.7b иногда отвечает просто именем инструмента («crypto-prices») вместо вызова.
  // Считаем такой ответ вызовом с аргументами по умолчанию.
  if (t && !t.startsWith("{")) {
    const bare = (tools || []).find((x) => {
      const n = String((x.function && x.function.name) || "")
      return n && t.toLowerCase() === n.toLowerCase()
    })
    if (bare) return { id: "call_bare_" + Date.now(), function: { name: bare.function.name, arguments: {} } }
  }
  if (!t.includes('"name"') || !t.includes("{")) return null
  t = t.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim()
  // 1.7b иногда оборачивает вызов в текст: «<tool>{"name": ...}</tool>» — берём сам JSON
  const from = t.indexOf("{")
  const to = t.lastIndexOf("}")
  if (from < 0 || to <= from) return null
  t = t.slice(from, to + 1)
  let obj
  try {
    obj = JSON.parse(t)
  } catch {
    return null
  }
  const name = obj.name || obj.tool || (obj.function && obj.function.name)
  if (!name) return null
  const known = (tools || []).find((x) => normName(x.function && x.function.name) === normName(name))
  let args = obj.arguments || obj.parameters || obj.input || (obj.function && obj.function.arguments) || {}
  if (typeof args === "string") {
    try {
      args = JSON.parse(args)
    } catch {
      args = {}
    }
  }
  return { id: "call_text_" + Date.now(), function: { name: known ? known.function.name : name, arguments: args } }
}

function toolLikely(list) {
  const arr = list || []
  let last = ""
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i] && arr[i].role === "user") {
      last = textOf(arr[i])
      break
    }
  }
  return /(созда|сдела|сформир|состав|напиши|запиши|экспорт|сохрани|word|документ|excel|таблиц|xlsx|docx|прочи|открой)/i.test(last)
}

// ---------- llama.cpp (llama-server) ----------
// llama-server отдаёт OpenAI-совместимый /v1/chat/completions и делает tool-calling сам (флаг --jinja),
// поэтому в режиме llamacpp пересобирать сообщения в формат Ollama не нужно.
function safeArgs(a) {
  if (a && typeof a === "object") return a
  if (typeof a !== "string") return {}
  try {
    return JSON.parse(a)
  } catch {
    return {}
  }
}

function openAIMessages(list) {
  const out = []
  for (const m of list || []) {
    if (!m || !m.role) continue
    const o = { role: m.role, content: typeof m.content === "string" ? m.content : textOf(m) }
    if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
      o.tool_calls = m.tool_calls.map((tc, i) => ({
        id: tc.id || "call_" + i,
        type: "function",
        function: {
          name: tc.function && tc.function.name,
          arguments: typeof tc.function?.arguments === "string" ? tc.function.arguments : JSON.stringify(tc.function?.arguments || {}),
        },
      }))
    }
    if (m.tool_call_id) o.tool_call_id = m.tool_call_id
    out.push(o)
  }
  return out
}

const UPSTREAM_TIMEOUT_MS = 120 * 1000
const HEALTH_PROBE_MS = 2000

function upstreamFetch(url, init, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return fetch(url, { ...init, signal: controller.signal })
    .finally(() => clearTimeout(timer))
}

function upstreamErrorMessage(prefix, cause) {
  if (cause && cause.name === "AbortError") {
    return `${prefix} timeout 120s: upstream ${urlOf(cause) || "ollama/llama.cpp"} did not respond`
  }
  return `${prefix} ${String(cause && cause.message ? cause.message : cause)}`
}

function urlOf(cause) {
  try { return cause && cause.cause && cause.cause.url } catch { return "" }
}

async function llamaChat({ model, messages, tools, temperature = 0.3, maxTokens = 1024 }) {
  const body = { model, messages, stream: false, temperature, max_tokens: maxTokens }
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools
    body.tool_choice = "auto"
  }
  const r = await upstreamFetch(`${OLLAMA}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!r.ok) {
    const t = await r.text().catch(() => "")
    throw new Error("llama-server " + r.status + ": " + t.slice(0, 300))
  }
  const d = await r.json()
  const m = (d.choices && d.choices[0] && d.choices[0].message) || {}
  return {
    message: {
      content: m.content || "",
      tool_calls: (m.tool_calls || []).map((tc) => ({
        function: { name: tc.function && tc.function.name, arguments: safeArgs(tc.function && tc.function.arguments) },
      })),
    },
    eval_count: d.usage && d.usage.completion_tokens,
  }
}

async function askNative(body, attempt) {
  const options = { num_predict: 1600 }
  if (typeof body.temperature === "number") options.temperature = Math.min(0.6, body.temperature + (attempt - 1) * 0.1)
  else options.temperature = 0.2 + (attempt - 1) * 0.1

  const tools = (body.tools || []).map((t) => ({
    type: "function",
    function: {
      name: t.function && t.function.name,
      description: (t.function && t.function.description) || "",
      parameters: (t.function && t.function.parameters) || { type: "object", properties: {} },
    },
  }))

  if (ENGINE === "llamacpp") {
    const toolsOAI = (body.tools || []).filter((t) => t && t.function)
    log("SEND(llamacpp) tools=" + JSON.stringify(toolsOAI.map((x) => x.function.name)) + " msgs=" + JSON.stringify((body.messages || []).map((x) => x.role + ":" + String(x.content).length)))
    let out
    try {
      out = await llamaChat({
        model: body.model,
        messages: openAIMessages(body.messages),
        tools: toolsOAI,
        temperature: options.temperature,
        maxTokens: 1600,
      })
    } catch (e) {
      log("llamacpp error: " + String(e))
      if (attempt >= 3) throw e
      return { message: { content: "", tool_calls: [] } }
    }
    const m2 = out.message || {}
    if (!Array.isArray(m2.tool_calls) || !m2.tool_calls.length) {
      const fake = parseTextCall(m2.content, tools)
      if (fake) {
        m2.tool_calls = [fake]
        m2.content = ""
        log("text-call: " + fake.function.name + " " + JSON.stringify(fake.function.arguments).slice(0, 200))
      }
    }
    return out
  }

  const payload = {
    model: body.model,
    messages: toOllamaMessages(body.messages, tools),
    tools,
    stream: false,
    think: false,
    options,
  }

  const r = await upstreamFetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  log("SEND tools=" + JSON.stringify(tools.map((x) => x.function.name)) + " msgs=" + JSON.stringify(payload.messages.map((x) => x.role + ":" + String(x.content).length)) + " sys=" + JSON.stringify(payload.messages[0].content).slice(0, 80))
  if (!r.ok) {
    const t = await r.text().catch(() => "")
    throw new Error("ollama " + r.status + ": " + t.slice(0, 300))
  }
  const data = await r.json()
  const m = data.message || {}
  if (!Array.isArray(m.tool_calls) || !m.tool_calls.length) {
    const fake = parseTextCall(m.content, tools)
    if (fake) {
      m.tool_calls = [fake]
      m.content = ""
      log("text-call: " + fake.function.name + " " + JSON.stringify(fake.function.arguments).slice(0, 200))
    }
  }
  return data
}

function newsSource(messages) {
  let src = ""
  for (const m of messages || []) {
    if (m && m.role === "tool") {
      const c = textOf(m)
      if (/Крипто-новости/.test(c)) src = c
    }
  }
  return src
}

function splitTrailingLink(line) {
  const m = line.match(/^(.*?)(\s*\((?:(?:[^()\n]{1,80}?):\s*)?https?:\/\/[^\s)]+\)|\s*https?:\/\/[^\s)]+)\s*$/)
  if (!m) return { body: line.trim(), link: "" }
  return { body: m[1].trim(), link: m[2].trim() }
}

// Локальный перевод пунктов новостей на русский (1.7b иногда копирует английский текст).
async function translateItems(model, texts) {
  const payload = {
    model,
    messages: [
      {
        role: "system",
        content:
          "Ты переводчик новостей. Переведи каждую строку на русский естественным языком, коротко и понятно. Названия сайтов, компаний и монет оставляй как есть, не переводи их на русский. Никогда не копируй английский текст.",
      },
      { role: "user", content: "Переведи на русский, каждая строка отдельно:\n" + texts.join("\n") },
    ],
    stream: false,
    think: false,
    options: { temperature: 0.2, num_predict: 2000 },
  }
  let d
  if (ENGINE === "llamacpp") {
    try {
      d = await llamaChat({ model, messages: payload.messages, temperature: 0.2, maxTokens: 2000 })
    } catch {
      return null
    }
  } else {
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!r.ok) return null
    d = await r.json()
  }
  const out = String((d.message || {}).content || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (out.length !== texts.length) return null
  if (!/[а-яё]/i.test(out.join(" "))) return null
  return out
}

async function russianizeNews(text, model) {
  try {
    const lines = text.split(/\r?\n/)
    const idx = []
    const bodies = []
    const links = []
    const tags = []
    lines.forEach((l, i) => {
      if (!/^\s*(?:\d+[.)]|[-*•])\s+\S/.test(l)) return
      const { body, link } = splitTrailingLink(l)
      let rest = body.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, "")
      const tag = (rest.match(/^\[([^\]]{1,40})\]\s*/) || [])[1] || ""
      if (tag) rest = rest.slice(tag.length + 2).trim()
      idx.push(i)
      links.push(link)
      tags.push(tag)
      bodies.push(rest)
    })
    if (!bodies.length) return text
    const tr = await translateItems(model, bodies)
    if (!tr) {
      log("news translate: не удалось (строки не совпали)")
      return text
    }
    const out = lines.slice()
    idx.forEach((li, k) => {
      const num = (lines[li].match(/^\s*(\d+)[.)]/) || [])[1]
      const head = num ? `${num}. ` : "- "
      const tag = tags[k] ? `[${tags[k]}] ` : ""
      const link = links[k] ? " " + links[k] : ""
      out[li] = head + tag + tr[k].replace(/^\s*(?:\d+[.)]|[-*•])\s+/, "") + link
    })
    log("news translate: ok " + idx.length)
    return out.join("\n")
  } catch {
    return text
  }
}

function mostlyLatin(text) {
  const cyr = (String(text).match(/[а-яё]/gi) || []).length
  const lat = (String(text).match(/[a-z]/gi) || []).length
  return lat > 0 && cyr / (cyr + lat) < 0.2
}

// 1.7b иногда вставляет иероглифы посреди русского слова — убираем их совсем.
function stripForeign(text) {
  return String(text || "").replace(/[\u0600-\u06FF\u0590-\u05FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g, "")
}

// 1.7b переписывает новости своими словами и теряет ссылки на источники —
// возвращаем их из результата инструмента к каждому пункту.
function restoreNewsLinks(text, messages) {
  try {
    if (!text || /https?:\/\//.test(text)) return text
    const src = newsSource(messages)
    if (!src) return text
    const links = [...src.matchAll(/\(([^()\n]{1,60}?):\s*(https?:\/\/[^\s)]+)\)/g)].map((x) => x[2])
    if (!links.length) return text
    const lines = text.split(/\r?\n/)
    let used = 0
    const out = lines.map((line) => {
      if (!/^\s*(?:\d+[.)]|[-*•])\s+\S/.test(line)) return line
      const url = links[used++]
      if (!url) return line
      return line.replace(/\s+$/, "") + " (" + url + ")"
    })
    if (used === 0) {
      return text + "\n\n" + links.map((u, n) => `${n + 1}. ${u}`).join("\n")
    }
    log("restore links: " + used + "/" + links.length)
    return out.join("\n")
  } catch {
    return text
  }
}

// 1.7b часто выводит ссылку голым URL — оборачиваем в скобки в конце пункта.
function wrapBareNewsLinks(text) {
  try {
    return String(text || "")
      .split(/\r?\n/)
      .map((line) => {
        if (!/^\s*(?:\d+[.)]|[-*•])\s+\S/.test(line)) return line
        const m = line.match(/^(.*?)(https?:\/\/[^\s)]+)(\s*)$/)
        if (!m) return line
        const before = m[1].replace(/\s+$/, "")
        if (before.endsWith("(")) return line
        return before + " (" + m[2] + ")" + m[3]
      })
      .join("\n")
  } catch {
    return text
  }
}

async function nativeChat(body, res) {
  const hasToolHistory = (body.messages || []).some((m) => m && m.role === "tool")
  if (!hasToolHistory && !needsTools(body.messages)) {
    log("no-tools: простой вопрос, инструменты не передаём")
    await plainChat(body, res, COMPACT_SYSTEM)
    return
  }
  const wantTool = toolLikely(body.messages)
  let last = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    let data
    try {
      data = await askNative(body, attempt)
    } catch (e) {
      log("ERR " + String(e))
      const status = (e && e.name === "AbortError") ? 504 : 502
      res.writeHead(status, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: upstreamErrorMessage("upstream", e) } }))
      return
    }
    const m = data.message || {}
    last = m
    const hasTools = Array.isArray(m.tool_calls) && m.tool_calls.length > 0
    const hasText = !!(m.content && m.content.trim())
    log(`attempt=${attempt} want=${wantTool} tools=${hasTools} text=${hasText} eval=${data.eval_count || 0}`)
    if (hasTools) break
    if (hasText && !(wantTool && attempt < 3)) break
  }

  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", Connection: "keep-alive" })

  const m = last || {}
  let calls = Array.isArray(m.tool_calls) ? m.tool_calls : []
  // 1.7b иногда повторяет один и тот же вызов несколько раз — оставляем уникальные
  const seen = new Set()
  calls = calls.filter((tc) => {
    const fn = tc.function || {}
    const key = String(fn.name) + "|" + JSON.stringify(fn.arguments || {})
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (calls.length) {
    calls.forEach((tc, i) => {
      const fn = tc.function || {}
      const args = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments || {})
      sse(res, chunk({ tool_calls: [{ index: i, id: tc.id || "call_" + Date.now() + "_" + i, type: "function", function: { name: fn.name, arguments: args } }] }))
    })
    sse(res, chunk({}, "tool_calls"))
  } else if (m.content && m.content.trim()) {
    let outText = wrapBareNewsLinks(restoreNewsLinks(m.content, body.messages))
    if (newsSource(body.messages)) {
      outText = stripForeign(outText)
      if (mostlyLatin(outText)) {
        const ru = await russianizeNews(outText, body.model)
        if (ru && ru !== outText) outText = stripForeign(ru)
      }
    }
    sse(res, chunk({ content: outText }))
    sse(res, chunk({}, "stop"))
  } else {
    const afterTool = (body.messages || []).some((x) => x.role === "tool")
    sse(res, chunk({ content: afterTool ? "Готово." : "Не получилось. Повтори запрос." }))
    sse(res, chunk({}, "stop"))
  }
  res.write("data: [DONE]\n\n")
  res.end()
}

const COMPACT_PLAIN = "Ты — Байт, локальный помощник. Отвечай ТОЛЬКО по-русски, коротко и по делу. Не выдумывай факты."

async function plainChat(body, res, defaultSys = COMPACT_PLAIN) {
  const msgs = []
  let sys = defaultSys
  for (const m of body.messages || []) {
    const content = textOf(m)
    if (m.role === "system") {
      // короткий system (голосовой агент) сохраняем как есть, длинный (память, env) — заменяем
      if (content && content.length < 2000) sys = content
      continue
    }
    msgs.push({ role: m.role, content })
  }
  msgs.unshift({ role: "system", content: sys })

  let last = ""
  for (let attempt = 1; attempt <= 3; attempt++) {
    let d
    try {
      if (ENGINE === "llamacpp") {
        d = await llamaChat({ model: body.model, messages: msgs, temperature: 0.3, maxTokens: 1024 })
      } else {
        const payload = {
          model: body.model,
          messages: msgs,
          stream: false,
          think: false,
          options: { temperature: 0.3, num_predict: 1024 },
        }
        const r = await upstreamFetch(`${OLLAMA}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        if (!r.ok) {
          const t = await r.text().catch(() => "")
          throw new Error("ollama " + r.status + ": " + t.slice(0, 300))
        }
        d = await r.json()
      }
    } catch (e) {
      const name = e && (e.name || (e.cause && e.cause.name)) || ""
      const netDown = /ECONNREFUSED|ENOTFOUND|ECONNRESET|socket hang up|socket closed|fetch failed|TypeError|EPIPE/i.test(String(e && e.message || e))
      if (netDown) {
        // апстрим недоступен (connection refused / dns / hang-up) — 502, не «200 empty» (#3 DeepSeek 07:18)
        log("plain upstream down (network): " + String(e))
        res.setHeader("Connection", "close")
        res.writeHead(502, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: { message: upstreamErrorMessage("upstream", e) } }))
        return
      }
            if (name === "AbortError") {
        // зависший апстрим: НЕ глотать в «200 пусто» — это 504 (#28 зам. DeepSeek п.7:
        // plain-catch обязан отличать AbortError и отдавать 504, иначе 120с зависание = 200-empty)
        log("plain upstream abort: " + String(e))
        res.setHeader("Connection", "close")
        res.writeHead(504, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: { message: upstreamErrorMessage("upstream", e) } }))
        return
      }
      const netDown2 = /ECONNREFUSED|ENOTFOUND|ECONNRESET|socket hang up|socket closed|fetch failed|TypeError|EPIPE/i.test(String(e && e.message || e))
      if (netDown2) {
        log("plain ollama upstream down (network): " + String(e))
        res.setHeader("Connection", "close")
        res.writeHead(502, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: { message: upstreamErrorMessage("upstream", e) } }))
        return
      }
            if (!String(e.message || "").startsWith("ollama ")) {
        // внутренняя ошибка движка (не сеть) — пустой ответ + лог (простой вопрос без tools не ломаем 502/504)
        log("plain llamacpp internal error: " + String(e))
        d = { message: { content: "" } }
      } else {
        log("plain ollama error: " + String(e))
        res.setHeader("Connection", "close")
        res.writeHead(502, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: { message: upstreamErrorMessage("upstream", e) } }))
        return
      }
    }
    const m = d.message || {}
    last = (m.content || "").trim()
    log(`plain attempt=${attempt} text=${!!last} eval=${d.eval_count || 0}`)
    if (last) break
  }

  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", Connection: "keep-alive" })
  sse(res, chunk({ content: last || "Не получилось. Повтори запрос." }))
  sse(res, chunk({}, "stop"))
  res.write("data: [DONE]\n\n")
  res.end()
}

async function plainProxy(body, res) {
  const upstream = await upstreamFetch(`${OLLAMA}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  res.writeHead(upstream.status, { "Content-Type": upstream.headers.get("content-type") || "application/json" })
  if (!upstream.body) {
    res.end()
    return
  }
  const reader = upstream.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    res.write(Buffer.from(value))
  }
  res.end()
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = req.url.split("?")[0]
    if (req.method === "GET" && pathname === "/v1/models") {
      const r = await upstreamFetch(`${OLLAMA}/v1/models`)
      const t = await r.text()
      res.writeHead(r.status, { "Content-Type": "application/json" })
      res.end(t)
      return
    }
    if (req.method === "GET" && pathname === "/health") {
      let upstreamOk = false
      try {
        const pr = await upstreamFetch(`${OLLAMA}/v1/models`, { method: "GET" }, HEALTH_PROBE_MS)
        upstreamOk = pr.ok
      } catch { upstreamOk = false }
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true, engine: ENGINE, upstreamOk, uptimeSec: Math.floor(process.uptime()), port: PORT }))
      return
    }
    if (req.method !== "POST" || pathname !== "/v1/chat/completions") {
      if (pathname === "/v1/chat/completions") {
        // точный путь + не-POST: 405 Allow: POST (остальные не-роуты — 404) (#2 DeepSeek 07:18)
        res.writeHead(405, { "Content-Type": "application/json", "Allow": "POST" })
        res.end(JSON.stringify({ error: { message: "method not allowed" } }))
        return
      }
      res.writeHead(404, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: "not found" } }))
      return
    }
    const contentLength = Number(req.headers["content-length"] || 0)
    if (contentLength && contentLength > MAX_BODY_BYTES) {
      res.setHeader("Connection", "close") // 413: корректно закрыть keep-alive (нет обрыва сокета под Node 19+; флейк ECONNRESET #39 кейсы 10/11)
      res.writeHead(413, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: "request body too large (5 MB)" } }))
      res.on("finish", () => req.destroy())
      return
    }
    const raw = await readBody(req)
    if (raw === null) {
      res.setHeader("Connection", "close")
      res.writeHead(413, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: "request body too large (5 MB)" } }))
      res.on("finish", () => req.destroy())
      return
    }
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: "bad json" } }))
      return
    }
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0
    if (hasTools) await nativeChat(body, res)
    else await plainChat(body, res)
  } catch (e) {
    log("FATAL " + String(e))
    try {
      res.writeHead(500, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: String(e) } }))
    } catch {}
  }
})

server.listen(PORT, "127.0.0.1", () => {
  const shutdownSig = (sig) => () => {
    log("proxy shutdown (" + sig + ")") // #53 DeepSeek: строка в лог, потом close, 3с дожить
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 3000)
  }
  process.on("SIGINT", shutdownSig("SIGINT"))
  process.on("SIGTERM", shutdownSig("SIGTERM"))
  console.log(`ollama-tools-proxy: http://127.0.0.1:${PORT}/v1 -> ${OLLAMA}`)
})
