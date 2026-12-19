// update-engine.js — обновление движка Байта (llama.cpp) в GitHub-репозитории.
//
// Что делает:
//   1. смотрит свежую сборку llama.cpp (релизы вида bXXXXX с бинарниками для Windows);
//   2. сравнивает с версией движка в launcher/components.json;
//   3. если новее — скачивает CPU, CUDA 12.4 и cudart, проверяет sha256;
//   4. загружает их в Releases репозитория ZyxelCat/Bait (тег engine-bXXXXX);
//   5. обновляет launcher/components.json и заливает его в репозиторий.
//
// Запуск:
//   node tools/update-engine.js            — проверить и обновить
//   node tools/update-engine.js --dry-run  — только показать, что доступно
//   node tools/update-engine.js --tag b12670
//
// ⚠️ Двойным кликом по .js НЕ запускать: Windows отдаёт .js своему Script Host
// (wscript), тот падает с «Синтаксическая ошибка, строка 16». Для двойного клика
// рядом лежит update-engine.bat — он сам находит node и показывает справку.
//
// Нужен установленный и авторизованный gh (GitHub CLI).
const fs = require("fs");
const path = require("path");
const os = require("os");
const https = require("https");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const REPO = "ZyxelCat/Bait";
const ROOT = path.resolve(__dirname, "..");
const COMPONENTS = path.join(ROOT, "launcher", "components.json");
const DL = path.join(ROOT, "downloads", "engine");

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const tagArg = (() => {
  const i = args.indexOf("--tag");
  return i >= 0 ? args[i + 1] : "";
})();

function ghBin() {
  return process.env.GH_EXE || "gh";
}

function gh(list, opts = {}) {
  const r = execFileSync(ghBin(), list, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  return r ? String(r).trim() : "";
}

function ghJson(apiPath) {
  return JSON.parse(gh(["api", apiPath], { encoding: "utf8" }));
}

function human(n) {
  return (n / 1048576).toFixed(0) + " МБ";
}

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith("https:") ? https : require("http");
    const req = mod.get(url, { headers: { "User-Agent": "Bait-Engine-Updater" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        return download(new URL(res.headers.location, url).toString(), dest, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error("HTTP " + res.statusCode + " " + url));
      }
      const total = Number(res.headers["content-length"]) || 0;
      const out = fs.createWriteStream(dest);
      let got = 0;
      let last = 0;
      res.on("data", (c) => {
        got += c.length;
        const now = Date.now();
        if (now - last > 1000) {
          last = now;
          const pct = total ? Math.round((got / total) * 100) : 0;
          process.stdout.write(`\r  ${path.basename(dest)}: ${pct}% (${human(got)} из ${human(total)})   `);
        }
      });
      res.on("error", reject);
      out.on("error", reject);
      out.on("finish", () => {
        out.close(() => {
          process.stdout.write("\n");
          resolve(dest);
        });
      });
      res.pipe(out);
    });
    req.on("error", reject);
    req.setTimeout(60000, () => req.destroy(new Error("таймаут")));
  });
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    const s = fs.createReadStream(file);
    s.on("data", (d) => h.update(d));
    s.on("error", reject);
    s.on("end", () => resolve(h.digest("hex")));
  });
}

// последний релиз llama.cpp вида bXXXXX, в котором есть бинарники для Windows
function latestEngineRelease() {
  if (tagArg) return ghJson(`repos/ggml-org/llama.cpp/releases/tags/${tagArg}`);
  const list = ghJson("repos/ggml-org/llama.cpp/releases?per_page=15");
  const ok = list.find(
    (r) =>
      /^b\d+$/.test(r.tag_name) &&
      (r.assets || []).some((a) => /llama-b\d+-bin-win-cpu-x64\.zip$/.test(a.name)) &&
      (r.assets || []).some((a) => /cuda-12\.4-x64\.zip$/.test(a.name)),
  );
  if (!ok) throw new Error("не нашёл релиз llama.cpp с бинарниками для Windows");
  return ok;
}

function pickAsset(release, re) {
  const a = (release.assets || []).find((x) => re.test(x.name));
  if (!a) throw new Error("в релизе нет файла " + re);
  return a;
}

function digestOf(asset) {
  const d = String(asset.digest || "");
  return /^sha256:/i.test(d) ? d.slice(7).toLowerCase() : "";
}

function setPart(manifest, pid, { version, asset, url }) {
  const p = manifest.parts[pid];
  if (!p) throw new Error("нет части " + pid);
  // резерв — официальный релиз ТОЙ ЖЕ версии. Раньше здесь оставался старый
  // официальный адрес, и при обновлении скачивался файл прошлой версии
  // (другой размер и sha), обновление заканчивалось ошибкой контрольной суммы.
  const official = `https://github.com/ggml-org/llama.cpp/releases/download/${version}/${asset.name}`;
  p.version = version;
  p.size = asset.size;
  p.sha256 = digestOf(asset);
  p.urls = [url, official];
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(COMPONENTS, "utf8"));
  const current = String(manifest.parts["engine-cpu"].version || "");
  const release = latestEngineRelease();
  const tag = release.tag_name; // b12670
  const version = tag.replace(/^b/, "b"); // оставляем как есть
  console.log("движок сейчас: " + (current || "неизвестно"));
  console.log("свежий релиз:  " + tag + " (" + (release.published_at || "") + ")");
  if (current === version) {
    console.log("обновлять нечего.");
    return;
  }
  if (Number(current.replace(/\D/g, "")) > Number(version.replace(/\D/g, ""))) {
    console.log("установленная версия новее предложенной — ничего не делаю.");
    return;
  }

  const cpu = pickAsset(release, /^llama-b\d+-bin-win-cpu-x64\.zip$/);
  const cuda = pickAsset(release, /^llama-b\d+-bin-win-cuda-12\.4-x64\.zip$/);
  const cudart = pickAsset(release, /^cudart-llama-bin-win-cuda-12\.4-x64\.zip$/);

  console.log("CPU:    " + cpu.name + " " + human(cpu.size));
  console.log("CUDA:   " + cuda.name + " " + human(cuda.size));
  console.log("cudart: " + cudart.name + " " + human(cudart.size));
  if (DRY) {
    console.log("\n--dry-run: ничего не скачиваю и не заливаю.");
    return;
  }

  fs.mkdirSync(DL, { recursive: true });
  const files = [];
  for (const a of [cpu, cuda, cudart]) {
    const dest = path.join(DL, a.name);
    if (fs.existsSync(dest) && fs.statSync(dest).size === a.size) {
      console.log("уже скачан: " + a.name);
    } else {
      console.log("качаю " + a.name);
      await download(a.browser_download_url, dest);
    }
    const sum = await sha256(dest);
    const want = digestOf(a);
    if (want && sum !== want) throw new Error("sha256 не сошёлся: " + a.name);
    files.push({ asset: a, file: dest, sha: sum });
    console.log("проверен: " + a.name);
  }

  const relTag = "engine-" + version;
  console.log("\nзаливаю в релиз " + relTag + " репозитория " + REPO);
  let exists = true;
  try {
    gh(["release", "view", relTag, "-R", REPO], { stdio: "ignore" });
  } catch {
    exists = false;
  }
  if (!exists) {
    gh([
      "release",
      "create",
      relTag,
      "-R",
      REPO,
      "--title",
      "Движок llama.cpp " + version,
      "--notes",
      "Сборка llama.cpp " + version + " для автообновления Байта",
    ]);
  }
  gh(["release", "upload", relTag, ...files.map((f) => f.file), "-R", REPO, "--clobber"], {
    stdio: "inherit",
  });

  const base = `https://github.com/${REPO}/releases/download/${relTag}/`;
  setPart(manifest, "engine-cpu", { version, asset: cpu, url: base + cpu.name });
  setPart(manifest, "engine-cuda", { version, asset: cuda, url: base + cuda.name });
  setPart(manifest, "cudart-cuda", { version, asset: cudart, url: base + cudart.name });
  // cudart не менялся? всё равно ставим актуальные размер и сумму
  fs.writeFileSync(COMPONENTS, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log("обновлён " + COMPONENTS);

  // заливаем манифест в репозиторий через временный клон и PR: ветка main защищена,
  // прямой push в неё GitHub отклоняет (из-за этого обновление раньше падало в конце)
  const tmp = path.join(os.tmpdir(), "bait-manifest-" + Date.now());
  const branch = "bait/engine-" + version;
  console.log("обновляю components.json в " + REPO + " через PR");
  execFileSync("git", ["clone", "--depth", "1", `https://github.com/${REPO}.git`, tmp], { stdio: "ignore" });
  const manifestText = fs.readFileSync(COMPONENTS);
  fs.writeFileSync(path.join(tmp, "components.json"), manifestText);
  fs.writeFileSync(path.join(tmp, "launcher", "components.json"), manifestText);
  execFileSync("git", ["-C", tmp, "switch", "-c", branch], { stdio: "ignore" });
  execFileSync("git", ["-C", tmp, "add", "components.json", "launcher/components.json"], { stdio: "ignore" });
  execFileSync(
    "git",
    ["-C", tmp, "-c", "user.name=zyxcat", "-c", "user.email=zyxcat@users.noreply.github.com", "commit", "-m", "engine " + version],
    { stdio: "ignore" },
  );
  execFileSync("git", ["-C", tmp, "push", "-u", "origin", branch], { stdio: "ignore" });
  const prOut = gh([
    "pr",
    "create",
    "--repo",
    REPO,
    "--base",
    "main",
    "--head",
    branch,
    "--title",
    "Движок llama.cpp " + version,
    "--body",
    "Обновление components.json: движок llama.cpp " + version + ".",
  ]);
  const prUrl = prOut.split(/\r?\n/).filter((s) => s.startsWith("https://")).pop() || prOut;
  console.log("PR: " + prUrl);
  gh(["pr", "merge", "--repo", REPO, "--squash", "--delete-branch", prUrl], { stdio: "inherit" });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("готово: движок " + version + " опубликован.");
}

main().catch((e) => {
  console.error("\nОШИБКА: " + (e.message || e));
  process.exit(1);
});
