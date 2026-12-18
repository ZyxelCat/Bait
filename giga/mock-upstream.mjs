// giga/mock-upstream.mjs — stdlib-only мок для app/proxy.mjs (тест на моке одной командой)
// Порты: 11535 (мок-апстрим). Поднимается giga/proxy-smoke.mjs, не руками.
//
// Режимы (env):
//   MOCK_HANG=1   — принимать соединение и молчать (для проверки 504 через 120 c)
//   MOCK_500=1    — отвечать 500 "boom" на /v1/chat/completions и /api/chat (для проверки 502)
// Без env: отвечает 200.
//   GET  /v1/models                     -> {"data":[{"id":"mock-model"}]}
//   POST /v1/chat/completions           -> tools -> tool_calls(univer-doc); без tools -> текст
//   POST /api/chat                      -> короткий ответ (для plain-режима и translateItems)
//   прочее                              -> 404

import http from "node:http"

const PORT = Number(process.env.MOCK_PORT || 11535)
const HANG = process.env.MOCK_HANG === "1"
const FAIL500 = process.env.MOCK_500 === "1"

function bodyText(req) {
  return new Promise((resolve) => {
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => resolve(raw))
  })
}

function jsonResponse(res, obj, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" })
  res.end(JSON.stringify(obj))
}

function chatResponse(body) {
  const hasTools = Array.isArray(body?.tools) && body.tools.length > 0
  return {
    id: "chatcmpl-mock",
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: "mock-model",
    choices: [
      {
        index: 0,
        message: hasTools
          ? { role: "assistant", content: "", tool_calls: [{ id: "call_mock", type: "function", function: { name: "univer-doc", arguments: "{}" } }] }
          : { role: "assistant", content: "мок-ответ без инструментов" },
        finish_reason: hasTools ? "tool_calls" : "stop",
      },
    ],
  }
}

const server = http.createServer(async (req, res) => {
  if (HANG) return // принял соединение и молчит → прокси получит AbortError → 504

  if (req.method === "GET" && req.url.includes("/v1/models")) {
    jsonResponse(res, { data: [{ id: "mock-model" }] })
    return
  }

  if (req.method === "POST" && req.url.includes("/api/chat")) {
    // /api/chat — Ollama-формат {model, message:{role,content}, done} (#48/DeepSeek п.4: plainChat ждёт m.message.content, не choices)
    if (FAIL500) { res.writeHead(500, { "Content-Type": "text/plain" }); res.end("boom"); return }
    const ollamaPlain = "мок-ответ plain (ollama)"
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ model: "mock-model", message: { role: "assistant", content: ollamaPlain }, done: true }))
    return
  }
  if (req.method === "POST" && req.url.includes("/v1/chat/completions")) {
    if (FAIL500) { res.writeHead(500, { "Content-Type": "text/plain" }); res.end("boom"); return }
    const raw = await bodyText(req)
    let body = {}
    try { body = JSON.parse(raw) } catch {}
    const hasTools = Array.isArray(body?.tools) && body.tools.length > 0
    const reply = {
      id: "chatcmpl-mock",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: "mock-model",
      choices: [
        {
          index: 0,
          message: hasTools
            ? { role: "assistant", content: "", tool_calls: [{ id: "call_mock", type: "function", function: { name: "univer-doc", arguments: "{}" } }] }
            : { role: "assistant", content: "мок-ответ без инструментов" },
          finish_reason: hasTools ? "tool_calls" : "stop",
        },
      ],
    }
    jsonResponse(res, reply)
    return
  }

  res.writeHead(404, { "Content-Type": "application/json" })
  res.end(JSON.stringify({ error: { message: "not found" } }))
})

server.listen(PORT, "127.0.0.1", () => console.log(`mock-upstream :${PORT} hang=${HANG} 500=${FAIL500}`))
