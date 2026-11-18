const { spawn, execFile } = require("child_process");
const net = require("net");
const fs = require("fs");
const path = require("path");
const http = require("http");

// На «чистой» машине PATH может быть урезан — системные утилиты по полному пути.
const SYS32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const TASKKILL = fs.existsSync(path.join(SYS32, "taskkill.exe")) ? path.join(SYS32, "taskkill.exe") : "taskkill";

// ---------- утилиты ----------
function logTo(file) {
  const stream = fs.createWriteStream(file, { flags: "a" });
  const write = (tag, chunk) => {
    const text = String(chunk || "");
    if (!text) return;
    stream.write(text.endsWith("\n") ? text : text + "\n");
  };
  return { stream, write };
}

function ts() {
  return new Date().toISOString().slice(11, 19);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Свободен ли порт на 127.0.0.1
function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

async function pickPort(preferred, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const p = preferred + i * 10;
    if (await isPortFree(p)) return p;
  }
  throw new Error("нет свободного порта от " + preferred);
}

function httpGet(url, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    req.on("timeout", () => {
      req.destroy();
      resolve({ status: 0, body: "" });
    });
    req.on("error", () => resolve({ status: 0, body: "" }));
  });
}

function httpPostJson(url, payload, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload);
    const u = new URL(url);
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname, method: "POST", timeout: timeoutMs, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ status: 0, body: "" });
    });
    req.on("error", () => resolve({ status: 0, body: "" }));
    req.write(body);
    req.end();
  });
}

function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    execFile(TASKKILL, ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve());
  });
}

// ---------- менеджер процессов ----------
class Engine {
  constructor(cfg, events = {}) {
    this.cfg = cfg;
    this.events = events;
    this.proc = null;
    this.port = null;
    this.proxyPort = null;
    this.restarts = 0;
    this.stopping = false;
  }

  emit(name, data) {
    try {
      if (this.events[name]) this.events[name](data);
    } catch {}
  }

  // запуск движка с ожиданием /health
  async startEngine() {
    const cfg = this.cfg;
    if (!fs.existsSync(cfg.engineExe)) throw new Error("нет llama-server.exe: " + cfg.engineExe);
    if (!fs.existsSync(cfg.modelPath)) throw new Error("нет модели: " + cfg.modelPath);

    this.emit("status", { step: "engine", text: "ищу свободный порт" });
    this.port = await pickPort(cfg.enginePort, 20);
    this.emit("log", `[${ts()}] engine port -> ${this.port}`);

    const logFile = path.join(cfg.logsDir, "engine.log");
    const writer = logTo(logFile);
    const t0 = Date.now();
    this.proc = spawn(cfg.engineExe, cfg.engineArgs(this.port), {
      cwd: path.dirname(cfg.engineExe),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.proc.stdout.on("data", (c) => writer.write("out", c));
    this.proc.stderr.on("data", (c) => writer.write("err", c));
    this.proc.on("exit", (code) => {
      writer.stream.end();
      this.emit("log", `[${ts()}] engine exited code=${code}`);
      if (!this.stopping) this.emit("crash", { who: "engine", code });
    });

    this.emit("status", { step: "engine", text: "загружаю модель (до 3 минут)" });
    const ok = await this.waitEngine(cfg.healthTimeoutMs || 180000);
    if (!ok) {
      await this.stop();
      throw new Error("движок не ответил на /health");
    }
    this.emit("log", `[${ts()}] engine ready за ${Math.round((Date.now() - t0) / 1000)} с`);
    return this.port;
  }

  async waitEngine(timeoutMs) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const r = await httpGet(`http://127.0.0.1:${this.port}/health`, 2000);
      if (r.status === 200 && /"ok"/.test(r.body)) return true;
      if (this.proc && this.proc.exitCode !== null) return false;
      await sleep(1000);
    }
    return false;
  }

  // первый запрос после старта ~40 с (компиляция CUDA-графов) — греем заранее
  async warmup() {
    const t0 = Date.now();
    this.emit("status", { step: "warmup", text: "прогреваю модель" });
    const r = await httpPostJson(
      `http://127.0.0.1:${this.port}/v1/chat/completions`,
      { model: this.cfg.modelAlias, messages: [{ role: "user", content: "привет" }], max_tokens: 4, stream: false },
      this.cfg.warmupTimeoutMs
    );
    const ms = Date.now() - t0;
    this.emit("log", `[${ts()}] warmup ${r.status} за ${ms} мс`);
    return r.status === 200;
  }

  async startProxy() {
    const cfg = this.cfg;
    this.proxyPort = await pickPort(cfg.proxyPort, 20);
    const logFile = path.join(cfg.logsDir, "proxy.log");
    const writer = logTo(logFile);
    this.proxy = spawn(cfg.nodeExe, [cfg.proxyEntry], {
      cwd: cfg.root,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ...(cfg.nodeEnv || {}),
        BAIT_ENGINE: "llamacpp",
        OLLAMA_BASE: `http://127.0.0.1:${this.port}`,
        OLLAMA_PROXY_PORT: String(this.proxyPort),
      },
    });
    this.proxy.stdout.on("data", (c) => writer.write("out", c));
    this.proxy.stderr.on("data", (c) => writer.write("err", c));
    this.proxy.on("exit", (code) => {
      writer.stream.end();
      this.emit("log", `[${ts()}] proxy exited code=${code}`);
      if (!this.stopping) this.emit("crash", { who: "proxy", code });
    });

    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      const r = await httpGet(`http://127.0.0.1:${this.proxyPort}/v1/models`, 2000);
      if (r.status === 200) {
        this.emit("log", `[${ts()}] proxy ready на ${this.proxyPort}`);
        return this.proxyPort;
      }
      await sleep(300);
    }
    throw new Error("прокси не поднялся");
  }

  async stop() {
    this.stopping = true;
    const pids = [this.proxy && this.proxy.pid, this.proc && this.proc.pid].filter(Boolean);
    for (const pid of pids) await killTree(pid);
    this.proc = null;
    this.proxy = null;
    this.emit("log", `[${ts()}] остановлено (${pids.join(", ") || "нечего"})`);
  }
}

module.exports = { Engine, pickPort, isPortFree, httpGet, httpPostJson, killTree, ts };
