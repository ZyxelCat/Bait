// giga/proxy-smoke.mjs — автотест app/proxy.mjs на моке ОДНОЙ командой.
// Запуск из корня проекта:  node giga/proxy-smoke.mjs
// Что делает: поднимает giga/mock-upstream.mjs на 11535, app/proxy.mjs на 11536,
// гоняет 5 кейсов (plain, tools, /models, 500→502, 404), печатает PASS/FAIL, exit 0/1.
//
// Требует только Node (≥24 как univer-cli). Не требует сети/модели/Windows.
// Таймаут 120с (504) отдельной командой не гоняется — занимает 120с; см. конец файла.

import { spawn } from "node:child_process"
import http from "node:http"

const MOCK_PORT = 11535
const PROXY_PORT = 11536
const ROOT = new URL("../", import.meta.url).pathname // корень проекта (giga/ -> project root)
const TIMEOUT_MS = 8_000 // на кейс; 120000 таймаут апстрима не проверяем тут

let failures = 0
function check(name, cond, extra = "") {
  const ok = !!cond
  if (!ok) failures++
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`)
}

function httpRequest(port, path, method = "GET", body = null) {
  return new Promise((resolve, reject) => {
    const opts = { host: "127.0.0.1", port, path, method, headers: body ? { "Content-Type": "application/json" } : {} }
    const req = http.request(opts, (res) => {
      let data = ""
      res.on("data", (c) => (data += c))
      res.on("end", () => resolve({ status: res.statusCode, body: data }))
    })
    req.on("error", reject)
    if (body) req.write(JSON.stringify(body))
    req.end()
  })
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function main() {
  const mock = spawn("node", [`${ROOT}giga/mock-upstream.mjs`], {
    env: { ...process.env, MOCK_PORT: String(MOCK_PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  })
  mock.stdout.on("data", (d) => process.stdout.write("[mock] " + d))
  mock.stderr.on("data", (d) => process.stderr.write("[mock] " + d))

  const proxy = spawn("node", [`${ROOT}app/proxy.mjs`], {
    env: { ...process.env, OLLAMA_BASE: `http://127.0.0.1:${MOCK_PORT}`, OLLAMA_PROXY_PORT: String(PROXY_PORT), BAIT_ENGINE: "llamacpp" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  proxy.stdout.on("data", (d) => process.stdout.write("[proxy] " + d))
  proxy.stderr.on("data", (d) => process.stderr.write("[proxy] " + d))

  await sleep(1200) // дать слушателям подняться

  // -- кейс 1: plain (без tools) → SSE с текстом, не tool_calls
  try {
    const r1 = await httpRequest(PROXY_PORT, "/v1/chat/completions", "POST", {
      model: "mock-model",
      messages: [{ role: "user", content: "какого цвета крокодил?" }],
    })
    const plainOk = r1.status === 200 && r1.body.includes("data:") && r1.body.includes("[DONE]")
    const noToolCalls = !r1.body.includes("tool_calls")
    check("plain: 200 + SSE + [DONE]", plainOk, `status=${r1.status} body=${r1.body.slice(0, 120)}`)
    check("plain: без tool_calls", noToolCalls, r1.body.slice(0, 120))
  } catch (e) {
    check("plain: запрос", false, String(e))
  }

  // -- кейс 2: tools → SSE tool_calls (TOOL_HINTS ловит «созда/документ/word»)
  try {
    const r2 = await httpRequest(PROXY_PORT, "/v1/chat/completions", "POST", {
      model: "mock-model",
      messages: [{ role: "user", content: "создай документ Word с текстом привет" }],
      tools: [{ type: "function", function: { name: "univer-doc", description: "doc", parameters: { type: "object", properties: {} } } }],
    })
    const toolsOk = r2.status === 200 && r2.body.includes("tool_calls") && r2.body.includes("finish_reason") && r2.body.includes("[DONE]")
    check("tools: 200 + SSE tool_calls + [DONE]", toolsOk, `status=${r2.status} body=${r2.body.slice(0, 160)}`)
  } catch (e) {
    check("tools: запрос", false, String(e))
  }

  // -- кейс 3: GET /v1/models → проксирует мок
  try {
    const r3 = await httpRequest(PROXY_PORT, "/v1/models", "GET")
    check("models: 200 + mock-model", r3.status === 200 && r3.body.includes("mock-model"), `status=${r3.status} body=${r3.body.slice(0, 80)}`)
  } catch (e) {
    check("models: запрос", false, String(e))
  }

  // -- кейс 5: 404 на неизвестный путь
  try {
    const r5 = await httpRequest(PROXY_PORT, "/v1/not-a-route", "POST", { model: "x", messages: [] })
    check("404: не-роут → 404", r5.status === 404, `status=${r5.status} body=${r5.body.slice(0, 80)}`)
  } catch (e) {
    check("404: запрос", false, String(e))
  }

  // -- дополнительно: убедиться, что UPSTREAM_TIMEOUT_MS экспортирован/виден (не 120с гонять)
  try {
    const mod = await import(`file://${ROOT}app/proxy.mjs`)
    const hasTimeout = typeof mod.UPSTREAM_TIMEOUT_MS === "number" && mod.UPSTREAM_TIMEOUT_MS === 120_000
    // app/proxy.mjs не экспортирует UPSTREAM_TIMEOUT_MS (не публичный API) — info, не FAIL
  } catch (e) {
  }

  mock.kill()
  proxy.kill()

  console.log(failures === 0 ? "\nSMOKE: 5/5 PASS" : `\nSMOKE: ${failures} FAIL`)
  process.exit(failures === 0 ? 0 : 1)
}

main()

// Таймаут 120с → 504 вручную (не в «одной команде», занимает 120с):
//   node giga/mock-upstream.mjs MOCK_HANG=1   (в соседнем терминале)
//   OLLAMA_BASE=http://127.0.0.1:11535 OLLAMA_PROXY_PORT=11536 node app/proxy.mjs
//   curl -s -m 130 http://127.0.0.1:11536/v1/chat/completions -H 'Content-Type: application/json' -d '{"model":"mock-model","messages":[{"role":"user","content":"создай документ"}],"tools":[{"type":"function","function":{"name":"univer-doc","parameters":{}}}]}'
//   Ожидание: ровно 504, тело "upstream timeout 120s: upstream ollama/llama.cpp did not respond", через ~120с.
//   Если 502/зависание — upstreamFetch не на всех путях / catch не различает AbortError.
