const path = require("path");
const os = require("os");
const fs = require("fs");

const ROOT = process.env.BAIT_ROOT || path.resolve(__dirname, "..");
function ensureDirs() {
  for (const d of ["logs", "data", "db"]) {
    fs.mkdirSync(path.join(ROOT, d), { recursive: true });
  }
}

const config = {
  root: ROOT,
  engineExe: path.join(ROOT, "engine", "llama-server.exe"),
  modelPath: process.env.BAIT_MODEL_PATH || path.join(ROOT, "models", "qwen3-1.7b-q4km.gguf"),
  proxyEntry: path.join(ROOT, "app", "proxy.mjs"),
  nodeExe: process.env.BAIT_NODE || process.execPath,
  // под Electron process.execPath = electron.exe: чтобы запустить .mjs как обычный node,
  // нужен ELECTRON_RUN_AS_NODE. В упакованной сборке сюда придёт свой node\node.exe.
  nodeEnv: process.versions.electron && !process.env.BAIT_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {},
  logsDir: path.join(ROOT, "logs"),
  // где лежат MEMORY.md и memory/ для инструмента bite_search.
  // Пока — рабочая модель в ~/.config/opencode, в упаковке будет %LOCALAPPDATA%\Bait\data.
  dataRoot: process.env.BAIT_DATA_ROOT || path.join(os.homedir(), ".config", "opencode"),
  // порты по умолчанию; при занятости берём следующий свободный
  enginePort: Number(process.env.BAIT_ENGINE_PORT || 11435),
  proxyPort: Number(process.env.BAIT_PROXY_PORT || 11436),
  modelAlias: "qwen3-1.7b",
  ctx: Number(process.env.BAIT_CTX || 16384),
  healthTimeoutMs: 180000,
  warmupTimeoutMs: 180000,
  // если у пользователя нет CUDA, лаунчер переключит на CPU-набор
  engineArgs(port) {
    return [
      "-m", config.modelPath,
      "--host", "127.0.0.1",
      "--port", String(port),
      "-c", String(config.ctx),
      "-ngl", "99",
      "-fa", "on",
      "--jinja",
      "--parallel", "1",
      "--no-webui",
      "--alias", config.modelAlias,
      "-t", "6",
      "-lv", "2",
    ];
  },
};

module.exports = { config, ensureDirs };
