// проверка: если первый URL недоступен, загрузчик берёт второй (GitHub)
const fs = require("fs");
const os = require("os");
const path = require("path");
const { create } = require("../launcher/components");

const root = path.join(os.tmpdir(), "bait-comp-test");
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });

const manifest = {
  parts: {
    test: {
      file: "engine-cpu-fallback-test.zip",
      size: 25116197,
      sha256: "f685542d9bec82679a15ceeb10c339fe3b6040e95dfcd384907bf69dc64e9c2b",
      dest: "engine",
      urls: [
        "https://github.com/ZyxelCat/Bite-Appdistrib-rezerv-downloads/releases/download/components-b12376/no-such-file-xyz.zip",
        "https://github.com/ggml-org/llama.cpp/releases/download/b12376/llama-b12376-bin-win-cpu-x64.zip",
      ],
    },
  },
  components: {
    test: { title: "тест резерва", parts: ["test"], ready: ["engine/llama-server.exe"] },
  },
};

const comps = create({ root }, manifest, { log: (l) => console.log("лог:", l) });

comps
  .install("test", (pr) => {
    if (pr.pct !== undefined) process.stdout.write(`\r${pr.text || pr.pct + "%"}`);
  })
  .then((ok) => {
    console.log("\nготово:", ok, "llama-server.exe:", fs.existsSync(path.join(root, "engine", "llama-server.exe")));
    fs.rmSync(root, { recursive: true, force: true });
  })
  .catch((e) => {
    console.log("\nошибка:", e.message);
  });
