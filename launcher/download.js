// download.js — скачивание модели при первом запуске (с докачкой и прогрессом)
const fs = require("fs");
const path = require("path");
const https = require("https");
const { URL } = require("url");

function head(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error("слишком много редиректов"));
    const u = new URL(url);
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "HEAD", timeout: 20000 },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve(head(new URL(res.headers.location, url).toString(), redirects + 1));
        }
        resolve({
          status: res.statusCode,
          size: Number(res.headers["content-length"] || 0),
          acceptRanges: /bytes/i.test(res.headers["accept-ranges"] || ""),
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("таймаут соединения")));
    req.on("error", reject);
    req.end();
  });
}

/**
 * Качает файл во временный .part и переименовывает по завершении.
 * onProgress({ got, total, pct, speed })
 */
async function download(url, dest, onProgress, redirects = 0) {
  if (redirects > 5) throw new Error("слишком много редиректов");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + ".part";
  const info = await head(url);
  const total = info.size;

  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  if (have && total && have >= total) {
    fs.renameSync(part, dest);
    return { size: have, resumed: false };
  }

  const headers = have && info.acceptRanges ? { Range: `bytes=${have}-` } : {};
  const u = new URL(url);

  await new Promise((resolve, reject) => {
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, headers, timeout: 60000 },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve(download(new URL(res.headers.location, url).toString(), dest, onProgress, redirects + 1));
        }
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          res.resume();
          return reject(new Error("HTTP " + res.statusCode));
        }
        const append = res.statusCode === 206;
        const out = fs.createWriteStream(part, { flags: append ? "a" : "w" });
        let got = append ? have : 0;
        const t0 = Date.now();
        let lastTick = 0;

        res.on("data", (chunk) => {
          got += chunk.length;
          const now = Date.now();
          if (now - lastTick > 300) {
            lastTick = now;
            const speed = got / Math.max(1, (now - t0) / 1000);
            onProgress({ got, total, pct: total ? Math.min(99.9, (got / total) * 100) : 0, speed });
          }
        });
        res.pipe(out);
        out.on("finish", () => {
          out.close(() => {
            try {
              fs.renameSync(part, dest);
            } catch (e) {
              return reject(e);
            }
            onProgress({ got, total: total || got, pct: 100, speed: got / Math.max(1, (Date.now() - t0) / 1000) });
            resolve();
          });
        });
        res.on("error", reject);
        out.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("таймаут загрузки")));
    req.on("error", reject);
    req.end();
  });

  return { size: fs.statSync(dest).size, resumed: have > 0 };
}

module.exports = { download, head };
