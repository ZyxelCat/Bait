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

function ghToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    return String(execFileSync(ghBin(), ["auth", "token"], { encoding: "utf8" })).trim();
  } catch {
    return "";
  }
}

// Заливка файла в релиз через uploads.github.com с показом процента, скорости и остатка.
// (gh release upload не показывает скорость, а нам надо видеть, почему долго)
function uploadAsset(releaseId, file, token) {
  return new Promise((resolve, reject) => {
    const name = path.basename(file);
    const size = fs.statSync(file).size;
    const url =
      `https://uploads.github.com/repos/${REPO}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`;
    console.log("заливаю " + name + " (" + human(size) + ")");
    const req = https.request(
      url,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/zip",
          "Content-Length": size,
          "User-Agent": "Bait-Engine-Updater",
          Accept: "application/vnd.github+json",
        },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          if (res.statusCode === 201) resolve(body ? JSON.parse(body) : {});
          else reject(new Error("GitHub ответил " + res.statusCode + " на заливку " + name + ": " + body.slice(0, 300)));
        });
      },
    );
    req.on("error", reject);
    const rs = fs.createReadStream(file);
    rs.on("error", reject);
    let sent = 0;
    let last = 0;
    let wSent = 0;
    let wT = Date.now();
    rs.on("data", (chunk) => {
      sent += chunk.length;
      const now = Date.now();
      if (now - last > 1000) {
        last = now;
        const pct = Math.round((sent / size) * 100);
        const speed = wT < now ? ((sent - wSent) / (now - wT)) * 1000 / 1048576 : 0;
        wSent = sent;
        wT = now;
        let tail = "";
        if (speed > 0.01) {
          const left = Math.round((size - sent) / 1048576 / speed);
          tail = ", осталось ~" + (left >= 60 ? Math.floor(left / 60) + " мин " + (left % 60) + " с" : left + " с");
        }
        process.stdout.write(`\r  ${name}: ${pct}% (${human(sent)} из ${human(size)}), ${speed.toFixed(2)} МБ/с${tail}   `);
      }
    });
    rs.pipe(req);
  });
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
      let wGot = 0;
      let wT = Date.now();
      res.on("data", (c) => {
        got += c.length;
        const now = Date.now();
        if (now - last > 1000) {
          last = now;
          const pct = total ? Math.round((got / total) * 100) : 0;
          const speed = wT < now ? ((got - wGot) / (now - wT)) * 1000 / 1048576 : 0;
          wGot = got;
          wT = now;
          let tail = "";
          if (total && speed > 0.01) {
            const left = Math.round((total - got) / 1048576 / speed);
            tail = ", осталось ~" + (left >= 60 ? Math.floor(left / 60) + " мин " + (left % 60) + " с" : left + " с");
          }
          process.stdout.write(
            `\r  ${path.basename(dest)}: ${pct}% (${human(got)} из ${human(total)}), ${speed.toFixed(2)} МБ/с${tail}   `,
          );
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
    const remoteVer = String(((remoteManifest().parts || {})["engine-cpu"] || {}).version || "");
    if (remoteVer === version) {
      console.log("обновлять нечего.");
      return;
    }
    console.log("в репозитории ещё " + (remoteVer || "неизвестно") + " - публикую манифест " + version);
    if (DRY) return;
    await publishManifest(version);
    console.log("готово: движок " + version + " опубликован.");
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
  const token = ghToken();
  if (!token) throw new Error("нет токена gh — выполни «gh auth login»");
  const relId = ghJson(`repos/${REPO}/releases/tags/${relTag}`).id;
  const oldAssets = ghJson(`repos/${REPO}/releases/${relId}/assets`) || [];
  for (const f of files) {
    const name = path.basename(f.file);
    const old = oldAssets.find((a) => a.name === name);
    if (old) {
      if (old.size === fs.statSync(f.file).size) {
        // такой файл уже залит в релиз в прошлый раз (например, упала только публикация манифеста)
        console.log("уже залит: " + name + " (" + human(old.size) + ")");
        continue;
      }
      // аналог --clobber: сначала удаляем прежний файл с тем же именем
      gh(["api", "-X", "DELETE", `repos/${REPO}/releases/assets/${old.id}`], { stdio: "ignore" });
    }
    const t0 = Date.now();
    await uploadAsset(relId, f.file, token);
    const secs = Math.max(1, (Date.now() - t0) / 1000);
    process.stdout.write("\n");
    console.log(`залито: ${name} за ${Math.round(secs)} с (${(fs.statSync(f.file).size / 1048576 / secs).toFixed(2)} МБ/с)`);
  }

  const base = `https://github.com/${REPO}/releases/download/${relTag}/`;
  setPart(manifest, "engine-cpu", { version, asset: cpu, url: base + cpu.name });
  setPart(manifest, "engine-cuda", { version, asset: cuda, url: base + cuda.name });
  setPart(manifest, "cudart-cuda", { version, asset: cudart, url: base + cudart.name });
  // cudart не менялся? всё равно ставим актуальные размер и сумму
  fs.writeFileSync(COMPONENTS, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log("обновлён " + COMPONENTS);

  // заливаем манифест в репозиторий (main защищён - только через PR)
  await publishManifest(version);
  console.log("готово: движок " + version + " опубликован.");
}

// корневой components.json из main (фид, который качает установленный Байт)
function remoteManifest() {
  try {
    const txt = execFileSync(
      ghBin(),
      ["api", `repos/${REPO}/contents/components.json`, "-H", "Accept: application/vnd.github.raw"],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    );
    return JSON.parse(String(txt));
  } catch {
    return {};
  }
}

// публикация манифеста: ветка -> push -> PR -> squash merge (прямой push в main запрещён)
async function publishManifest(version) {
  const tmp = path.join(os.tmpdir(), "bait-manifest-" + Date.now());
  const branch = "bait/engine-" + version;
  const git = (list) => execFileSync("git", list, { encoding: "utf8", stdio: "pipe" });
  console.log("обновляю components.json в " + REPO + " через PR");
  git(["clone", "--depth", "1", `https://github.com/${REPO}.git`, tmp]);
  git(["-C", tmp, "checkout", "-b", branch]);
  fs.copyFileSync(COMPONENTS, path.join(tmp, "components.json"));
  const launcherDir = path.join(tmp, "launcher");
  if (fs.existsSync(launcherDir)) fs.copyFileSync(COMPONENTS, path.join(launcherDir, "components.json"));
  git(["-C", tmp, "add", "components.json", "launcher/components.json"]);
  git(["-C", tmp, "-c", "user.name=zyxcat", "-c", "user.email=zyxcat@users.noreply.github.com", "commit", "-m", "engine " + version]);
  git(["-C", tmp, "push", "origin", branch]);
  const prUrl = gh([
    "pr", "create", "--repo", REPO, "--base", "main", "--head", branch,
    "--title", "engine " + version + ": components.json (движок llama.cpp " + version + ")",
    "--body", "Автообновление движка llama.cpp до " + version + ".",
  ]);
  console.log("PR: " + prUrl);
  gh(["pr", "merge", branch, "--repo", REPO, "--squash", "--delete-branch"], { stdio: "ignore" });
  fs.rmSync(tmp, { recursive: true, force: true });
  // локальная копия корневого манифеста тоже обновляется, чтобы совпадать с main
  try {
    fs.copyFileSync(COMPONENTS, path.join(ROOT, "components.json"));
  } catch {}
}

main().catch((e) => {
  console.error("\nОШИБКА: " + (e.message || e));
  process.exit(1);
});
