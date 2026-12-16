const path = require("path");
const os = require("os");
const fs = require("fs");

// В разработке корень — папка проекта (electron.exe рядом с launcher/).
// В собранном виде exe называется Bait.exe, и корень — папка, где он лежит.
const exeDir = process.versions.electron ? path.dirname(process.execPath) : null;
const packaged = !!(exeDir && !/^electron(\.exe)?$/i.test(path.basename(process.execPath)));
const ROOT = process.env.BAIT_ROOT || (packaged ? exeDir : path.resolve(__dirname, ".."));

function ensureDirs() {
  for (const d of ["logs", "data", "db", "models"]) {
    fs.mkdirSync(path.join(ROOT, d), { recursive: true });
  }
}

const config = {
  root: ROOT,
  engineExe: path.join(ROOT, "engine", "llama-server.exe"),
  modelPath: process.env.BAIT_MODEL_PATH || path.join(ROOT, "models", "qwen3-1.7b-q4km.gguf"),
  modelUrl:
    process.env.BAIT_MODEL_URL ||
    "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
  // запасные источники модели, если основной недоступен
  modelUrls: [
    process.env.BAIT_MODEL_URL ||
      "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
    "https://github.com/ZyxelCat/Bite-Appdistrib-rezerv-downloads/releases/download/model-qwen3-1.7b/qwen3-1.7b-q4km.gguf",
  ],
  proxyEntry: path.join(ROOT, "app", "proxy.mjs"),
  nodeExe: process.env.BAIT_NODE || process.execPath,
  // под Electron process.execPath = electron.exe: чтобы запустить .mjs как обычный node,
  // нужен ELECTRON_RUN_AS_NODE. В упакованной сборке сюда придёт свой node\node.exe.
  nodeEnv: process.versions.electron && !process.env.BAIT_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {},
  logsDir: path.join(ROOT, "logs"),
  // где лежат MEMORY.md и memory/ для инструмента bite_search.
  // В разработке — рабочая модель в ~/.config/opencode, в собранном виде — data рядом с программой
  // (установщик ставит Байта в %LOCALAPPDATA%\Bait, так что это и есть данные пользователя).
  dataRoot:
    process.env.BAIT_DATA_ROOT ||
    (packaged ? path.join(ROOT, "data") : path.join(os.homedir(), ".config", "opencode")),
  packaged,
  // порты по умолчанию; при занятости берём следующий свободный
  enginePort: Number(process.env.BAIT_ENGINE_PORT || 11435),
  proxyPort: Number(process.env.BAIT_PROXY_PORT || 11436),
  modelAlias: "qwen3-1.7b",
  // ---------- голос ----------
  // автономный Python с Vosk лежит в voice-runtime (может появиться позже — после докачки)
  voiceRuntime: path.join(ROOT, "voice-runtime"),
  get pythonExe() {
    return (
      process.env.BAIT_PYTHON ||
      (fs.existsSync(path.join(ROOT, "voice-runtime", "python.exe"))
        ? path.join(ROOT, "voice-runtime", "python.exe")
        : "py")
    );
  },
  // stt.py — распознавание речи (Vosk). В разработке берём рабочий из opencode,
  // в собранном виде — копия в {корень}\voice\stt.py.
  sttScript:
    process.env.BAIT_STT ||
    (packaged
      ? path.join(ROOT, "voice", "stt.py")
      : path.join(os.homedir(), ".config", "opencode", "plugins", "voice", "stt.py")),
  // пусто = ищем по порядку: voice-runtime\model, затем ~/.config/opencode/vosk-model-*
  get sttModel() {
    if (process.env.BAIT_STT_MODEL) return process.env.BAIT_STT_MODEL;
    return fs.existsSync(path.join(ROOT, "voice-runtime", "model")) ? path.join(ROOT, "voice-runtime", "model") : "";
  },
  // английская модель (необязательна): если скачана — Байт понимает английскую речь
  get sttModelEn() {
    if (process.env.BAIT_STT_MODEL_EN) return process.env.BAIT_STT_MODEL_EN;
    for (const name of ["model-en", "model-small-en"]) {
      const p = path.join(ROOT, "voice-runtime", name);
      if (fs.existsSync(p)) return p;
    }
    return "";
  },
  voiceName: process.env.BAIT_VOICE_NAME || "Microsoft Irina Desktop",
  voiceRate: Number(process.env.BAIT_VOICE_RATE || 0),
  settingsPath: path.join(ROOT, "data", "settings.json"),
  // ---------- офис (univer-cli) ----------
  // В разработке берём глобально установленный univer-cli, в поставке — копию в {корень}\univer.
  univerCli:
    process.env.BAIT_UNIVER ||
    (packaged
      ? path.join(ROOT, "univer", "univer-cli", "dist", "bin.js")
      : path.join(os.homedir(), "Programs", "node", "node_modules", "univer-cli", "dist", "bin.js")),
  outDir: process.env.BAIT_OFFICE_DIR || path.join(os.homedir(), "Documents", "Office"),
  workDir: path.join(os.homedir(), "AppData", "Local", "univer-work"),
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
