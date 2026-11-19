#!/usr/bin/env node
/**
 * build.js — пересборка дистрибутивов Байта без агента.
 *
 * Запуск: двойной клик по build.bat в корне проекта (откроется меню).
 * Или из консоли:
 *   build.bat check   — только проверка синтаксиса кода (секунды)
 *   build.bat base    — Base-установщик (≈5 минут)
 *   build.bat full    — Base + Full (≈35 минут)
 *   build.bat all     — всё, включая portable (≈50 минут)
 *   build.bat sign    — только подписи
 *
 * Скрипт сам: проверяет код, закрывает запущенные копии Байта (иначе папка
 * dist занята), гоняет pack → sign → установщики → sign → portable → sign,
 * пишет лог в logs\build-<дата>.txt и показывает итоговые размеры и подписи.
 */
"use strict";

const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const ROOT = path.resolve(__dirname, "..");
const LOGS = path.join(ROOT, "logs");
const PS = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const ISCC = path.join(process.env.LOCALAPPDATA || "", "Programs", "Inno Setup 6", "ISCC.exe");
const ELECTRON = path.join(ROOT, "node_modules", "electron", "dist", "electron.exe");
const MODEL = path.join(ROOT, "models", "qwen3-1.7b-q4km.gguf");

let logFile = null;
const t0 = Date.now();

// ---------- вывод ----------
function pad(n) {
  return String(n).padStart(2, "0");
}
function nowStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function say(text = "") {
  process.stdout.write(text + "\n");
  if (logFile) {
    try {
      fs.appendFileSync(logFile, text + "\n");
    } catch {}
  }
}
function mins(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} с`;
  return `${Math.floor(s / 60)} мин ${pad(s % 60)} с`;
}

// ---------- запуск внешних команд ----------
function runCmd(cmd, args, title) {
  return new Promise((resolve, reject) => {
    const t = Date.now();
    const p = spawn(cmd, args, { cwd: ROOT, windowsHide: true });
    const pipe = (d) => {
      const text = d.toString();
      process.stdout.write(text);
      if (logFile) {
        try {
          fs.appendFileSync(logFile, text);
        } catch {}
      }
    };
    p.stdout.on("data", pipe);
    p.stderr.on("data", pipe);
    p.on("error", (e) => reject(new Error(`${title}: не удалось запустить (${e.message})`)));
    p.on("close", (code) => {
      if (code === 0) {
        say(`--- ${title}: готово за ${mins(Date.now() - t)} ---`);
        resolve();
      } else {
        reject(new Error(`${title}: завершилось с кодом ${code}`));
      }
    });
  });
}

function runPs(script, args, title) {
  const full = path.join(ROOT, script);
  if (!fs.existsSync(full)) return Promise.reject(new Error(`нет файла ${script}`));
  say(`\n=== ${title} ===`);
  return runCmd(PS, ["-ExecutionPolicy", "Bypass", "-NoProfile", "-File", full, ...args], title);
}

// ---------- шаги ----------
function collectJs(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "__pycache__") continue;
      collectJs(p, acc);
    } else if (/\.(js|mjs|cjs)$/i.test(e.name)) {
      acc.push(p);
    }
  }
  return acc;
}

async function stepCheck() {
  say("\n=== проверка кода ===");
  const files = [];
  for (const rel of ["launcher", "app"]) {
    const dir = path.join(ROOT, rel);
    if (fs.existsSync(dir)) collectJs(dir, files);
  }
  let bad = 0;
  for (const f of files) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8", windowsHide: true });
    if (r.status !== 0) {
      bad++;
      say(`ОШИБКА в ${path.relative(ROOT, f)}:`);
      say((r.stderr || "").split("\n").slice(0, 6).join("\n"));
    }
  }
  if (bad) throw new Error(`проверка кода: ошибок ${bad}`);
  say(`--- проверка кода: ${files.length} файлов, всё чисто ---`);
}

function kill(images) {
  const r = spawnSync("taskkill", ["/F", "/IM", images], { encoding: "utf8", windowsHide: true });
  return r.status === 0;
}

async function stepKill() {
  say("\n=== закрываю запущенные копии Байта ===");
  let killed = 0;
  for (const img of ["Bait.exe", "electron.exe", "llama-server.exe"]) {
    if (kill(img)) killed++;
  }
  say(killed ? "  старые процессы закрыты" : "  запущенных копий не было");
  await new Promise((r) => setTimeout(r, 2500));
}

async function stepSummary() {
  say("\n================ ИТОГ ================");
  const files = [
    "dist\\Bait-Base-Internet-Setup-0.1.0.exe",
    "dist\\Bait-Full-Offline-Setup-0.1.0.exe",
    "dist\\Bait-Portable-Offline-0.1.0.zip",
  ];
  for (const rel of files) {
    const p = path.join(ROOT, rel);
    const name = path.basename(rel);
    if (fs.existsSync(p)) {
      say("  " + name.padEnd(36) + String(Math.round(fs.statSync(p).size / 1048576)).padStart(5) + " МБ");
    } else {
      say("  " + name.padEnd(36) + "нет");
    }
  }

  const exes = ["dist\\Bait\\Bait.exe", "dist\\BaitPortable\\Bait.exe", ...files.filter((f) => f.endsWith(".exe"))]
    .map((r) => path.join(ROOT, r))
    .filter((p) => fs.existsSync(p));
  if (exes.length) {
    const items = exes.map((p) => `'${path.relative(ROOT, p)}|${p}'`).join(",");
    const cmd =
      `@(${items}) | ForEach-Object { $p = $_.Split('|'); '  ' + $p[0] + '  ->  ' + (Get-AuthenticodeSignature $p[1]).Status }`;
    const r = spawnSync(PS, ["-NoProfile", "-Command", cmd], { encoding: "utf8", windowsHide: true });
    say("");
    say("  подписи (UnknownError = подписано, корень не доверен — это норма):");
    say((r.stdout || "").trimEnd() || "  не удалось прочитать");
  }
  say("");
  say("  готовые файлы: " + path.join(ROOT, "dist"));
  say("  всего времени: " + mins(Date.now() - t0));
  say("======================================");
}

const STEPS = {
  check: stepCheck,
  kill: stepKill,
  pack: () => runPs("tools\\pack.ps1", [], "сборка папки dist"),
  sign: () => runPs("tools\\sign.ps1", [], "подписи"),
  base: () => runPs("tools\\make-installers.ps1", ["-BaseOnly"], "Base-установщик"),
  installers: () => runPs("tools\\make-installers.ps1", [], "установщики Base + Full"),
  portable: () => runPs("tools\\make-portable.ps1", [], "portable (папка + zip)"),
  summary: stepSummary,
};

const MODES = {
  check: { title: "только проверка кода", steps: ["check"] },
  base: { title: "Base-установщик", steps: ["check", "kill", "pack", "sign", "base", "sign", "summary"] },
  full: { title: "Base + Full", steps: ["check", "kill", "pack", "sign", "installers", "sign", "summary"] },
  all: { title: "всё, включая portable", steps: ["check", "kill", "pack", "sign", "installers", "sign", "portable", "sign", "summary"] },
  sign: { title: "только подписи", steps: ["sign", "summary"] },
  summary: { title: "только итог (размеры и подписи)", steps: ["summary"] },
};

const MENU = [
  ["check", "только проверка кода (секунды)"],
  ["base", "Base-установщик (≈5 минут)"],
  ["full", "Base + Full (≈35 минут)"],
  ["all", "всё, включая portable (≈50 минут)"],
  ["sign", "только подписи"],
  ["summary", "только итог: размеры и подписи"],
];

// ---------- проверки окружения ----------
function preflight(mode) {
  const need = [];
  if (!fs.existsSync(PS)) need.push("PowerShell: " + PS);
  if (mode !== "check" && mode !== "sign" && !fs.existsSync(ELECTRON)) need.push("electron: " + ELECTRON);
  if ((mode === "base" || mode === "full" || mode === "all") && !fs.existsSync(ISCC)) need.push("Inno Setup: " + ISCC);
  if ((mode === "full" || mode === "all") && !fs.existsSync(MODEL)) need.push("модель: " + MODEL);

  if (need.length) {
    say("\nНе хватает для сборки:");
    for (const n of need) say("  - " + n);
    throw new Error("не хватает файлов для сборки");
  }
}

// ---------- меню ----------
function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (a) => {
      rl.close();
      resolve(a.trim());
    });
  });
}

async function menu() {
  say("");
  say("  Сборка дистрибутивов Байта");
  say("  ---------------------------");
  MENU.forEach(([id, title], i) => say(`   ${i + 1}) ${title}`));
  say("   0) выход");
  say("");
  const answer = await ask("  номер и Enter: ");
  const idx = Number(answer) - 1;
  if (answer === "0" || answer === "") return null;
  if (!Number.isInteger(idx) || idx < 0 || idx >= MENU.length) {
    say("  такого варианта нет");
    return null;
  }
  return MENU[idx][0];
}

// ---------- главный ход ----------
async function main() {
  fs.mkdirSync(LOGS, { recursive: true });
  const d = new Date();
  const logName = `build-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.txt`;
  logFile = path.join(LOGS, logName);

  let mode = (process.argv[2] || "").toLowerCase().replace(/^--?/, "");
  if (mode === "help" || mode === "-h") {
    say("Режимы: " + Object.keys(MODES).join(", "));
    return 0;
  }
  if (!MODES[mode]) {
    if (!process.stdin.isTTY) {
      say("Режимы: " + Object.keys(MODES).join(", "));
      return 1;
    }
    mode = await menu();
    if (!mode) {
      say("  нечего делать, выходим");
      return 0;
    }
  }

  say(`[${nowStamp()}] сборка: ${mode} — ${MODES[mode].title}`);
  say(`лог: ${path.relative(ROOT, logFile)}`);

  preflight(mode);
  for (const step of MODES[mode].steps) {
    await STEPS[step]();
  }
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code || 0;
  })
  .catch((e) => {
    say("");
    say("СБОРКА ОСТАНОВЛЕНА: " + e.message);
    if (logFile) say("лог: " + logFile);
    process.exitCode = 1;
  });
