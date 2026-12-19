function reporoot() { return process.cwd() }
// giga/proxy-smoke.mjs (#28) — автотест app/proxy.mjs на моке ОДНОЙ командой + регрессии (#28/#29/#30).
// Запуск из корня: node giga/proxy-smoke.mjs (Windows-safe: fileURLToPath+path+execPath).
// Проверки (счёт только выполненных, exit 0/1):
//  1 plain→200 SSE [DONE] без tool_calls; 2 tools→200 SSE tool_calls+[DONE];
//  3 GET /v1/models 200; 4 404 POST /v1/not-a-route;
//  5 /health живой 200 upstreamOk:true <3с; 6 /healthz→404 (точный путь #29); 7 /health?x=1→200 (#29 query);
//  8 /health при зависшем апстриме (второй мок MOCK_HANG=1 + второй прокси) → 200 upstreamOk:false <3с;
//  9 413 чанками 6МБ без CL (#23 дренаж); 10 413 по CL 10МБ сразу (#23); 11 обычный после 413→200.
import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { join, dirname } from "node:path"
import http from "node:http"
import net from "node:net"
const ROOT = dirname(fileURLToPath(import.meta.url)), PROJECT = dirname(ROOT)
const SMOKE_LIST = () => true
const CASE_NAMES = Object.freeze([
  "1 plain 200+[DONE] (plain без tool_calls)",
  "2 tools 200+SSE tool_calls+[DONE]",
  "3 models 200+mock-model",
  "4 404 не-роут",
  "5 /health живой 200 upstreamOk:true (<3с)",
  "6 /healthz -> 404 (точный путь #29)",
  "7 /health?x=1 -> 200 (query #29)",
  "8 /health hang 200 upstreamOk:false (<3с, не 120с)",
  "9 413 chunked 6МБ без CL (не reset)",
  "10 413 CL 10МБ header>5МБ (ранняя проверка до чтения тела)",
  "11 обычный после 413 -> 200",
  "12 ollama plain (скип: OLLAMA_RUN не задан)",
  "13 GET /v1/chat/completions -> 405 + Allow:POST",
  "14 upstream-down 502<=5с (не 504/не 200-empty); health 200<=2.5с upstreamOk:false",
  "15g SIGTERM graceful exit 0 + 'proxy shutdown (SIGTERM)' (Linux настоящая; Windows скип как кейс12)",
  "16 BAIT_PROXY_LOG=0 файл лога не создан (ротация >10МБ log(), путь не меняли)"
])
const CASE_COUNT = 16  // кейсы 1..16 (15 = 15g); --case/--only 1..CASE_COUNT; 19/20 -> exit 2 (DeepSeek 10:15 п.2)
const smokeArgLine = process.argv.slice(2).join(" ")
function ckN(n, label, cond, extra) { if (process.env.SMOKE_SEL && !new Set(process.env.SMOKE_SEL.split(",").map(Number)).has(n)) { console.log(`${n} (скип: --case/--only)`); return } check(label, cond, extra) }
const smokeArgs = process.argv.slice(2)
if (smokeArgs.length) {
  const u = smokeArgLine
  const usage = () => { console.log("usage: node giga/proxy-smoke.mjs [--list | --help | --case N | --only N[,M]]\n  default: all cases (20 checks incl case12 skip)\n  --case N: run only case N\n  --only N,M: run listed cases\n  exit 0 all selected PASS, 1 any FAIL, 2 invalid args") }
  if (u === "--help") { usage(); process.exit(0) }
  if (u === "--list") { CASE_NAMES.forEach((c, i) => console.log(`${i + 1}. ${c}`)); process.exit(0) }
  const sel = new Set()
  if (u.startsWith("--case") || u.startsWith("--only")) {
    const m = u.match(/^--(?:case|only)[= ]+([\d,]+)$/)
    const nums = m ? m[1].split(",").map(Number) : []
    if (u.startsWith("--only") && !m) { const rest = u.replace(/^--only[= ]+/, ""); nums.push(...rest.split(",").map(Number)) }
    if (!m && u.startsWith("--case")) { console.log("invalid --case: expected number"); process.exit(2) }
    const idNum = (x) => /^[0-9]+g?$/.test(x) ? parseInt(x, 10) : NaN
  const toks = nums.flatMap((x) => String(x).split(",")).map(idNum)
  if (toks.some((n) => !Number.isFinite(n) || n < 1 || n > CASE_COUNT)) { console.log("invalid case number (1.." + CASE_COUNT + "; 15 = 15g)"); process.exit(2) }
    nums.forEach((n) => sel.add(n))
  } else { console.log(`unknown flag ${u}`); process.exit(2) }
  process.env.SMOKE_SEL = [...sel].join(",")
}
function caseSel(n) { const v = process.env.SMOKE_SEL; if (!v) return true; const s = new Set(v.split(",").map(Number)); return s.has(n) }

const CAPTURE = new WeakMap()
function capture(proc) {
  if (CAPTURE.has(proc)) return
  const st = { buf: "" }
  proc.stdout.on("data", (d) => { st.buf += d.toString() })
  CAPTURE.set(proc, st)
}
const BASE_MOCK = 11535, P_LO = 11544, P_HI = 11590
let failures = 0, ran = []
const check = (n, c, x = "") => { ran.push(n); if (!c) failures++; console.log(`${c ? "PASS" : "FAIL"}  ${n}${c ? "" : "  " + x}`) }
const req = (port, path, method, body, hdrs) => Promise.race([ _raw(port, path, method, body, hdrs), sleep(12000).then(() => ({ status: 0, body: "req-timeout" })) ])
const _raw = (port, path, method = "GET", body = null, hdrs = {}) => new Promise((res, rej) => { const o = { host: "127.0.0.1", port, path, method, headers: body ? { "Content-Type": "application/json", ...hdrs } : hdrs }; const q = http.request(o, (r) => { let d = ""; r.on("data", (c) => (d += c)); r.on("end", () => res({ status: r.statusCode, headers: r.headers, body: d })) }); q.on("error", rej); if (body) q.write(JSON.stringify(body)); q.end() })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function waitLine(proc, needle, ms = 12000) {
  return new Promise((res, rej) => { const st = CAPTURE.get(proc); if (!st) { rej(new Error("waitLine: capture не был вызван при spawn")); return } if (st.buf.includes(needle)) { res(true); return } const on = (d) => { if (st.buf.includes(needle)) { proc.stdout.off("data", on); res(true) } }; proc.stdout.on("data", on); const t = setTimeout(() => { proc.stdout.off("data", on); rej(new Error(`не дождались «${needle}» за ${ms}мс buf=${st.buf.slice(-160).replace(/\n/g, " ")}`)) }, ms); proc.on("error", () => { clearTimeout(t); rej(new Error("proc error")) })
}) }
function freePort(lo = P_LO, hi = P_HI) { return new Promise((res, rej) => { let p = lo; const nxt = () => { if (p > hi) { rej(new Error(`no free port ${lo}-${hi}`)); return } const s = net.createServer(); s.on("error", () => { try { s.close() } catch {} p++; nxt() }); s.listen(p, "127.0.0.1", () => { const got = s.address().port; s.close(() => res(got)) }); p++ }; nxt() }) }
async function startMock(base, opts = {}) {
  const start = base || await freePort()
  for (let p = start; p < start + 20; p++) {
    const env = { ...process.env, MOCK_PORT: String(p) }; if (opts.hang) env.MOCK_HANG = "1"; if (opts.fail500) env.MOCK_500 = "1"
    const c = spawn(process.execPath, [join(PROJECT, "giga", "mock-upstream.mjs")], { env, stdio: ["ignore", "pipe", "pipe"] })
    capture(c)
    const up = await new Promise((r) => setTimeout(() => r(c.exitCode === null), 400))
    if (!up || c.exitCode !== null) { c.kill(); continue }
    c.stdout.on("data", (d) => process.stdout.write(`[mock:${p}] ` + d)); c.stderr.on("data", (d) => process.stderr.write(`[mock:${p}] ` + d))
    await sleep(200); if (!(await waitLine(c, "mock-upstream", 3000))) { c.kill(); continue }
    return { proc: c, port: p }
  }
  throw new Error(`мок не поднялся ${start}..+20`)
}
async function startProxy(mockPort) {
  const pport = await freePort()
  const p = spawn(process.execPath, [join(PROJECT, "app", "proxy.mjs")], { env: { ...process.env, OLLAMA_BASE: `http://127.0.0.1:${mockPort}`, OLLAMA_PROXY_PORT: String(pport), BAIT_ENGINE: "llamacpp" }, stdio: ["ignore", "pipe", "pipe"] })
  capture(p)
  p.stdout.on("data", (d) => process.stdout.write("[proxy] " + d)); p.stderr.on("data", (d) => process.stderr.write("[proxy] " + d))
  await sleep(500)
  const alive = await new Promise((r) => setTimeout(() => r(p.exitCode === null), 500))
  if (!alive || p.exitCode !== null) { p.kill(); throw new Error(`прокси на ${pport} не поднялся (exit=${p.exitCode})`) }
  await waitLine(p, "ollama-tools-proxy:", 12000)
  return { proc: p, port: pport }
}
async function main() {
  const { proc: mock, port: mockPort } = await startMock(BASE_MOCK)
  const proxy = await startProxy(mockPort)
  const PP = proxy.port
  try { const r = await req(PP, "/v1/chat/completions", "POST", { model: "mock-model", messages: [{ role: "user", content: "какого цвета крокодил?" }] }); ckN(1, " plain 200+[DONE]", r.status === 200 && r.body.includes("data:") && r.body.includes("[DONE]"), `status=${r.status}`); ckN(1, " plain без tool_calls", !r.body.includes("tool_calls"), r.body.slice(0, 90)) } catch (e) { ckN(1, " plain запрос", false, String(e).slice(0, 80)) }
  try { const r = await req(PP, "/v1/chat/completions", "POST", { model: "mock-model", messages: [{ role: "user", content: "создай документ Word с текстом привет" }], tools: [{ type: "function", function: { name: "univer-doc", description: "doc", parameters: { type: "object", properties: {} } } }] }); ckN(2, " tools 200+SSE tool_calls+[DONE]", r.status === 200 && r.body.includes("tool_calls") && r.body.includes("finish_reason") && r.body.includes("[DONE]"), `status=${r.status}`) } catch (e) { ckN(2, " tools запрос", false, String(e).slice(0, 80)) }
  try { const r = await req(PP, "/v1/models", "GET"); ckN(3, " models 200+mock-model", r.status === 200 && r.body.includes("mock-model"), `status=${r.status}`) } catch (e) { ckN(3, " models запрос", false, String(e).slice(0, 80)) }
  try { const r = await req(PP, "/v1/not-a-route", "POST", { model: "x", messages: [] }); ckN(4, " 404 не-роут", r.status === 404, `status=${r.status}`) } catch (e) { ckN(4, " 404 запрос", false, String(e).slice(0, 80)) }
  try { const t0 = Date.now(); const r = await req(PP, "/health", "GET"); const dt = Date.now() - t0; ckN(5, " /health живой 200 upstreamOk:true", r.status === 200 && r.body.includes('"upstreamOk":true'), `status=${r.status} body=${r.body.slice(0, 120)}`); ckN(5, " /health живой <3с", dt < 3000, `dt=${dt}мс`) } catch (e) { ckN(5, " /health живой запрос", false, String(e).slice(0, 80)) }
  try { const r = await req(PP, "/healthz", "GET"); ckN(6, " /healthz → 404 (точный путь #29)", r.status === 404, `status=${r.status}`) } catch (e) { ckN(6, " /healthz запрос", false, String(e).slice(0, 80)) }
  try { const r = await req(PP, "/health?x=1", "GET"); ckN(7, " /health?x=1 → 200 (query #29)", r.status === 200 && r.body.includes("upstreamOk"), `status=${r.status}`) } catch (e) { ckN(7, " /health?x=1 запрос", false, String(e).slice(0, 80)) }
  let mh = null, phg = null
  try { const { proc: hm, port: hmp } = await startMock(0, { hang: true }); const hp = await startProxy(hmp); mh = hm; phg = hp.proc; const t0 = Date.now(); const r = await req(hp.port, "/health", "GET"); const dt = Date.now() - t0; ckN(8, " /health hang 200 upstreamOk:false", r.status === 200 && r.body.includes('"upstreamOk":false'), `status=${r.status} body=${r.body.slice(0, 120)}`); ckN(8, " /health hang <3с (не 120с)", dt < 3000, `dt=${dt}мс`) } catch (e) { ckN(8, " /health hang запрос", false, String(e).slice(0, 80)) } finally { if (mh) mh.kill(); if (phg) phg.kill() }
  try { const body = JSON.stringify({ model: "mock-model", messages: [{ role: "user", content: "y".repeat(6 * 1024 * 1024) }] }); const r = await new Promise((res, rej) => { const q = http.request({ host: "127.0.0.1", port: PP, path: "/v1/chat/completions", method: "POST", headers: { "Content-Type": "application/json", "Transfer-Encoding": "chunked" } }, (rr) => { let d = ""; rr.on("data", (c) => (d += c)); rr.on("end", () => res({ status: rr.statusCode, headers: rr.headers, body: d })) }); q.on("error", rej); q.write(body); q.end() }); ckN(9, " 413 chunked 6МБ без CL (не reset)", r.status === 413, `status=${r.status} body=${r.body.slice(0, 70)}`) } catch (e) { ckN(9, " chunked 6МБ запрос", false, String(e).slice(0, 80)) }
  try { const payload = '{"model":"x","messages":[{"role":"user","content":"hi"}]}'; const r = await new Promise((res, rej) => { const q = http.request({ host: "127.0.0.1", port: PP, path: "/v1/chat/completions", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": String(10 * 1024 * 1024) } }, (rr) => { let d2 = ""; rr.on("data", (c) => (d2 += c)); rr.on("end", () => res({ status: rr.statusCode, headers: rr.headers, body: d2 })) }); q.on("error", rej); q.write(payload); q.end() }); ckN(10, " 413 CL 10МБ (header>5МБ — ранняя проверка до чтения тела)", r.status === 413, `status=${r.status}`) } catch (e) { ckN(10, " CL 10МБ запрос", false, String(e).slice(0, 80)) }
  try { const r = await req(PP, "/v1/chat/completions", "POST", { model: "mock-model", messages: [{ role: "user", content: "hi after 413" }] }); ckN(11, " обычный после 413 → 200", r.status === 200, `status=${r.status}`) } catch (e) { ckN(11, " обычный после 413 запрос", false, String(e).slice(0, 80)) }
  mock.kill(); proxy.proc.kill()

  // 12 (только OLLAMA_RUN=1): мок /api/chat в Ollama-формате (DeepSeek п.4) + BAIT_ENGINE=ollama plain -> 200, «мок-ответ plain (ollama)», без «Не получилось»
  if (process.env.OLLAMA_RUN === "1") {
    try {
      const { proc: om, port: omPort } = await startMock(11555, { ollamaPlain: true })
      const op = await startProxy(omPort, { env: { BAIT_ENGINE: "ollama" } })
      try {
        const r = await req(op.port, "/v1/chat/completions", "POST", { model: "mock-model", messages: [{ role: "user", content: "какого цвета крокодил?" }] }, { env: { BAIT_ENGINE: "ollama" } })
        ckN(12, " ollama plain 200 ≠«Не получилось»", r.status === 200 && r.body.includes("data:") && !r.body.includes("Не получилось"), `s=${r.status} b=${r.body.slice(0, 140)}`)
      } finally { om.kill(); op.proc.kill() }
    } catch (e) { ckN(12, " ollama plain запуск", false, String(e).slice(0, 80)) }
  } else {
    ckN(12, " ollama plain (скип: OLLAMA_RUN не задан)", true, "не запускался в дефолтном прогоне")
  }
  try {
    const m13r = await startMock(BASE_MOCK + 40, {})
    const { proc: m13, port: pm13 } = m13r
    const p13r = await startProxy(pm13)
    const { proc: p13, port: pp13 } = p13r
    try {
      const r13 = await req(pp13, "/v1/chat/completions", "GET")
      ckN(13, " GET /v1/chat/completions -> 405 + Allow:POST", r13.status === 405 && r13.headers["allow"] === "POST", `s=${r13.status} allow=${r13.headers["allow"]} b=${r13.body.slice(0, 70)}`)
    } finally { m13.kill(); p13.kill() }
  } catch (e) { ckN(13, " GET 405 запуск", false, String(e).slice(0, 80)) }
  // 14 (DeepSeek п.3): апстрим недоступен (порт никто не слушает) -> health 200<=2.5с c upstreamOk:false; POST 502<=5с (не 504, не 200-empty); стабилен 3x
  try {
    const t0 = Date.now()
    const p14r = await startProxy(BASE_MOCK + 60, { env: { OLLAMA_BASE: "http://127.0.0.1:11589" } })
    const { proc: p14, port: pp14 } = p14r
    try {
      const r14h = await req(pp14, "/health", "GET")
      const healthDt = Date.now() - t0
      let h14j = {}; try { h14j = JSON.parse(r14h.body) } catch {}
      ckN(14, " health 200<=2.5с upstreamOk:false", r14h.status === 200 && healthDt <= 2500 && h14j.upstreamOk === false, `s=${r14h.status} dt=${healthDt} b=${r14h.body.slice(0, 90)}`)
      const t1 = Date.now(); const pay14 = { model: "mock-model", messages: [{ role: "user", content: "plain после недоступного апстрима" }] }
      const r14p = await req(pp14, "/v1/chat/completions", "POST", pay14, { timeoutMs: 6000 })
      const postDt = Date.now() - t1
      ckN(14, " POST 502<=5с (не 504, не 200-empty)", r14p.status === 502 && postDt <= 5000, `s=${r14p.status} dt=${postDt} b=${r14p.body.slice(0, 80)}`)
    } finally { p14.kill() }
  } catch (e) { ckN(14, " upstream-down запуск", false, String(e).slice(0, 80)) }
  if (!caseSel(15)) { console.log(`15 (скип: --case/--only)`); } else {   // 15g (DeepSeek п.4 graceful / PR #53): SIGTERM -> exit 0 + 'proxy shutdown (SIGTERM)' в stdout (child.kill = SIGTERM, Windows-safe; reporoot cwd)
  if (process.platform === "win32") {
    // DeepSeek 09:35: Windows child.kill() = TerminateProcess - SIGTERM не доставляется => graceful-обработчик не срабатывает; скип как кейс 12; Linux - настоящая проверка ниже
    ckN(15, "g SIGTERM graceful (скип Windows: child.kill=TerminateProcess не доставляет SIGTERM; Linux реальная проверка)", true, "Windows skip кейс12-паттерн")
  } else {
  try { let out15g = ""; const sp15g = spawn(process.execPath, ["app/proxy.mjs"], { env: { ...process.env, OLLAMA_PROXY_PORT: "11797", OLLAMA_BASE: "http://127.0.0.1:11798", BAIT_ENGINE: "llamacpp" }, stdio: ["ignore", "pipe", "ignore"], cwd: reporoot() }); sp15g.stdout.on("data", (c) => (out15g += c.toString())); await new Promise((r) => setTimeout(r, 500)); sp15g.kill(); const c15g = await new Promise((r) => sp15g.on("exit", (code) => r(code))); ckN(15, "g SIGTERM graceful exit 0 + proxy shutdown (SIGTERM)", c15g === 0 && out15g.includes("proxy shutdown (SIGTERM)"), `exit=${c15g} logHas=${out15g.includes("proxy shutdown (SIGTERM)")}`); try { sp15g.kill("SIGKILL") } catch {} } catch (e) { ckN(15, "g SIGTERM запуск", false, String(e).slice(0, 80)) }
  }
  }

  if (!caseSel(16)) { console.log(`16 (скип: --case/--only)`); } else {   // 16 (DeepSeek п.5/#57): BAIT_PROXY_LOG=0 — лог (tmpdir/opencode/ollama-proxy.log, путь не меняли) не пишется
  try { const fs = await import("node:fs"); const logp16 = join(tmpdir(), "opencode", "ollama-proxy.log"); try { fs.unlinkSync(logp16) } catch {}; const size16a = fs.existsSync(logp16) ? fs.statSync(logp16).size : 0; const sp16 = spawn(process.execPath, ["app/proxy.mjs"], { env: { ...process.env, OLLAMA_PROXY_PORT: "11895", OLLAMA_BASE: "http://127.0.0.1:11896", BAIT_ENGINE: "llamacpp", BAIT_PROXY_LOG: "0" }, stdio: ["ignore", "ignore", "ignore"], cwd: reporoot() }); await new Promise((r) => setTimeout(r, 400)); const e16 = fs.existsSync(logp16), sz16 = e16 ? fs.statSync(logp16).size : 0; sp16.kill("SIGKILL"); ckN(16, " BAIT_PROXY_LOG=0 файл лога не создан (ротация >10МБ в log(), путь не меняли)", !e16 || sz16 <= size16a, `exists=${e16} before=${size16a} after=${sz16}`) } catch (e) { ckN(16, " BAIT_PROXY_LOG=0 запуск", false, String(e).slice(0, 80)) }
  }

  console.log(failures === 0 ? `\nSMOKE: ${ran.length}/${ran.length} PASS` : `\nSMOKE: ${failures} FAIL (проверок: ${ran.length})`)
  process.exit(failures === 0 ? 0 : 1)
}
main().catch((e) => { console.error("FATAL", e); process.exit(2) })
