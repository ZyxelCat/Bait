// giga/proxy-smoke.mjs — автотест app/proxy.mjs на моке ОДНОЙ командой (Windows-safe).
// Запуск из корня проекта:  node giga/proxy-smoke.mjs   (или node.exe giga\proxy-smoke.mjs)
// Что делает: поднимает giga/mock-upstream.mjs на 11535, app/proxy.mjs на 11536,
// гоняет 4 кейса (plain, tools, /models, 404) + опциональный 502-кейс (MOCK_500=1),
// печатает PASS/FAIL, exit 0/1.
//
// Windows-фиксы (по замечанию DeepSeek к PR #20):
//   - ROOT через fileURLToPath + path.join (не new URL("../").pathname → /C:/...);
//   - process.execPath вместо "node" (Windows: node может не быть в PATH / это shim);
//   - ждём строку «mock-upstream :11535» / «ollama-tools-proxy:» от процессов, не sleep(1200);
//   - убран мёртвый import("../app/proxy.mjs") — он поднимал второй сервер на 11436 (конфликт);
//   - 502-кейс реальный: поднимаем ВТОРОЙ мок на 11534 с MOCK_500=1 и нацеливаем прокси на него
//     (не перезапускаем мок на том же порту — гонка/занятость);
//   - итог считает только реально выполненные проверки (нет «5/5» при 4 кейсах).
// Требует только Node (≥24 как univer-cli). Не требует сети/модели/Windows (но работает и на Windows).
// Таймаут 120с (504) отдельной командой не гоняется — занимает 120с; см. конец файла.

import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { join, dirname } from "node:path"
import http from "node:http"

const MOCK_PORT = 11535
const PROXY_PORT = 11536
const MOCK_500_PORT = 11534 // второй мок для 502-кейса (не трогает основной)
const ROOT = dirname(fileURLToPath(import.meta.url)) // .../giga
const PROJECT = dirname(ROOT) // .../windows-project
const TIMEOUT_MS = 8_000 // на кейс

let failures = 0
const ran = [] // имена реально выполненных проверок (для честного итога)
function check(name, cond, extra = "") {
  ran.push(name)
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

function waitForLine(proc, needle, ms = 6000) {
  return new Promise((resolve, reject) => {
    const seen = []
    const onData = (d) => {
      seen.push(d.toString())
      if (d.toString().includes(needle)) { proc.stdout.off("data", onData); resolve(true) }
    }
    proc.stdout.on("data", onData)
    const t = setTimeout(() => { proc.stdout.off("data", onData); reject(new Error(`не дождались «${needle}» за ${ms}мс: ${seen.join("").slice(0, 200)}`)) }, ms)
    proc.on("error", () => { clearTimeout(t); reject(new Error("process error")) })
  })
}

async function startMock(port, opts = {}) {
  const env = { ...process.env, MOCK_PORT: String(port) }
  if (opts.hang) env.MOCK_HANG = "1"
  if (opts.fail500) env.MOCK_500 = "1"
  const p = spawn(process.execPath, [join(PROJECT, "giga", "mock-upstream.mjs")], {
    env, stdio: ["ignore", "pipe", "pipe"],
  })
  p.stdout.on("data", (d) => process.stdout.write(`[mock:${port}] ` + d))
  p.stderr.on("data", (d) => process.stderr.write(`[mock:${port}] ` + d))
  await waitForLine(p, `mock-upstream :${port}`, 6000)
  return p
}

async function startProxy(upstreamPort, proxyPort) {
  const p = spawn(process.execPath, [join(PROJECT, "app", "proxy.mjs")], {
    env: { ...process.env, OLLAMA_BASE: `http://127.0.0.1:${upstreamPort}`, OLLAMA_PROXY_PORT: String(proxyPort), BAIT_ENGINE: "llamacpp" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  p.stdout.on("data", (d) => process.stdout.write("[proxy] " + d))
  p.stderr.on("data", (d) => process.stderr.write("[proxy] " + d))
  await waitForLine(p, "ollama-tools-proxy:", 6000)
  return p
}

async function main() {
  const mock = await startMock(MOCK_PORT)
  const proxy = await startProxy(MOCK_PORT, PROXY_PORT)

  // -- кейс 1: plain (без tools) → SSE с текстом, не tool_calls
  try {
    const r1 = await httpRequest(PROXY_PORT, "/v1/chat/completions", "POST", {
      model: "mock-model",
      messages: [{ role: "user", content: "какого цвета крокодил?" }],
    })
    check("plain: 200 + SSE + [DONE]", r1.status === 200 && r1.body.includes("data:") && r1.body.includes("[DONE]"), `status=${r1.status} body=${r1.body.slice(0, 120)}`)
    check("plain: без tool_calls", !r1.body.includes("tool_calls"), r1.body.slice(0, 120))
  } catch (e) {
    check("plain: запрос", false, String(e))
  }

  // -- кейс 2: tools → SSE tool_calls (TOOL_HINTS ловит «созда», не «сделай»)
  try {
    const r2 = await httpRequest(PROXY_PORT, "/v1/chat/completions", "POST", {
      model: "mock-model",
      messages: [{ role: "user", content: "создай документ Word с текстом привет" }],
      tools: [{ type: "function", function: { name: "univer-doc", description: "doc", parameters: { type: "object", properties: {} } } }],
    })
    check("tools: 200 + SSE tool_calls + [DONE]", r2.status === 200 && r2.body.includes("tool_calls") && r2.body.includes("finish_reason") && r2.body.includes("[DONE]"), `status=${r2.status} body=${r2.body.slice(0, 160)}`)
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

  // -- кейс 4: 404 на неизвестный путь
  try {
    const r4 = await httpRequest(PROXY_PORT, "/v1/not-a-route", "POST", { model: "x", messages: [] })
    check("404: не-роут → 404", r4.status === 404, `status=${r4.status} body=${r4.body.slice(0, 80)}`)
  } catch (e) {
    check("404: запрос", false, String(e))
  }

  // -- кейс 5 (реальный, не жёсткая строка): второй мок с MOCK_500=1 → 502 (не 504, не 200)
  //    поднимаем отдельный мок на 11534 и отдельный прокси на 11537, чтобы не трогать основной
  let mock500 = null, proxy502 = null
  try {
    mock500 = await startMock(MOCK_500_PORT, { fail500: true })
    proxy502 = await startProxy(MOCK_500_PORT, 11537)
    const r5 = await httpRequest(11537, "/v1/chat/completions", "POST", {
      model: "mock-model",
      messages: [{ role: "user", content: "создай документ" }],
      tools: [{ type: "function", function: { name: "univer-doc", parameters: { type: "object", properties: {} } } }],
    })
    check("500-мок: 502 (не 504, не 200)", r5.status === 502, `status=${r5.status} body=${r5.body.slice(0, 120)}`)
  } catch (e) {
    check("500-мок: запрос", false, String(e))
  } finally {
    if (mock500) mock500.kill()
    if (proxy502) proxy502.kill()
  }

  mock.kill()
  proxy.kill()

  console.log(failures === 0 ? `\nSMOKE: ${ran.length}/${ran.length} PASS` : `\nSMOKE: ${failures} FAIL (проверок: ${ran.length})`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error("FATAL", e); process.exit(2) })

// Таймаут 120с → 504 вручную (не в «одной команде», занимает 120с):
//   $env:MOCK_HANG=1; node giga/mock-upstream.mjs   (или MOCK_HANG=1 node giga/mock-upstream.mjs)
//   OLLAMA_BASE=http://127.0.0.1:11535 OLLAMA_PROXY_PORT=11536 node app/proxy.mjs
//   curl -s -m 130 http://127.0.0.1:11536/v1/chat/completions -H 'Content-Type: application/json' -d '{"model":"mock-model","messages":[{"role":"user","content":"создай документ"}],"tools":[{"type":"function","function":{"name":"univer-doc","parameters":{}}}]}'
//   Ожидание: ровно 504, тело "upstream timeout 120s: upstream ollama/llama.cpp did not respond", через ~120с.
//   MOCK_HANG — env-переменная, не аргумент командной строки (в mock-upstream.mjs читается process.env.MOCK_HANG).
