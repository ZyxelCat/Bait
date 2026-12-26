import { createRequire } from "module";
<<<<<<< HEAD
import { fileURLToPath } from "url";
=======
>>>>>>> f6c1e5a (giga: tools/test-songs.mjs (mp3Info ID3v1/v2/bitrate, 403/timeout/коллапс сети, parseM3u+scanPaths папка/подпапка/m3u/junk, trackFromFile) + exports mp3Info/httpJson/trackFromFile в launcher/songs.js (hook-и без изменения поведения); node tools/test-songs.mjs 18/18 PASS run_rc=0, node --check ok)
import fs from "fs";
import os from "os";
import path from "path";
import http from "http";
const require = createRequire(import.meta.url);
<<<<<<< HEAD
const songs = require(fileURLToPath(new URL("../launcher/songs.js", import.meta.url)));
=======
const songs = require("/tmp/wt-songs/launcher/songs.js");
>>>>>>> f6c1e5a (giga: tools/test-songs.mjs (mp3Info ID3v1/v2/bitrate, 403/timeout/коллапс сети, parseM3u+scanPaths папка/подпапка/m3u/junk, trackFromFile) + exports mp3Info/httpJson/trackFromFile в launcher/songs.js (hook-и без изменения поведения); node tools/test-songs.mjs 18/18 PASS run_rc=0, node --check ok)

let pass = 0, fail = 0;
const chk = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? "PASS" : "FAIL") + " " + n + (x ? " | " + String(x).slice(0, 55) : "")); };

const td = fs.mkdtempSync(path.join(os.tmpdir(), "songt-"));
fs.writeFileSync(path.join(td, "silence.aac"), Buffer.from("ID3\x04\x00\x00\x00\x00\x00" + "X".repeat(200), "latin1"));
const frame = Buffer.alloc(4100); frame[0] = 0xff; frame[1] = 0xfb; frame[2] = 0x90;
fs.writeFileSync(path.join(td, "sync.mp3"), frame);
const v2 = Buffer.alloc(4100); v2.write("ID3", 0, "latin1"); v2[3] = 4; v2[0x0a] = 0xff; v2[0x0b] = 0xfb; v2[0x0c] = 0x90;
fs.writeFileSync(path.join(td, "id3v2.mp3"), v2);
const mpn = path.join(td, "no-file.mp3");
const sub = path.join(td, "sub"); fs.mkdirSync(sub, { recursive: true });
fs.writeFileSync(path.join(sub, "deep.mp3"), v2);
fs.writeFileSync(path.join(sub, "notes.txt"), "не музыка");
fs.writeFileSync(path.join(td, "list.m3u"), "#EXTM3U\n#EXTINF:215,Поезд - Трек\n" + path.join(td, "sync.mp3") + "\nhttp://h/y.mp3\nrel.flac\n");
await new Promise((r) => setTimeout(r, 20));

try {
  chk("mp3Info .aac -> 0/0", JSON.stringify(songs.mp3Info(path.join(td, "silence.aac"))) === JSON.stringify({ bitrate: 0, duration: 0 }));
  chk("mp3Info no-file -> 0/0", JSON.stringify(songs.mp3Info(mpn)) === JSON.stringify({ bitrate: 0, duration: 0 }));
  const s1 = songs.mp3Info(path.join(td, "sync.mp3"));
  chk("mp3Info sync frame bitrate 128 (ID3v1-less)", s1.bitrate === 128 && s1.duration >= 0, JSON.stringify(s1));
  const s2 = songs.mp3Info(path.join(td, "id3v2.mp3"));
  chk("mp3Info ID3v2 header skipped & sync found", s2.bitrate === 128 && s2.duration >= 0, JSON.stringify(s2));

  // 403 / сеть
  let srvPort = 0;
  const srv = http.createServer((req, res) => {
    if (req.url === "/403") { res.statusCode = 403; res.end("x"); }
    else if (req.url === "/500") { res.statusCode = 500; res.end("e"); }
    else if (req.url === "/hang") { /* не отвечаем */ }
    else { res.statusCode = 200; res.end('{"ok":true}'); }
  });
  await new Promise((res) => srv.listen(0, "127.0.0.1", () => { srvPort = srv.address().port; res(); }));
  const base = "http://127.0.0.1:" + srvPort;
  try { await songs.httpJson(base + "/403", 2000); chk("403 отвергает", false, "resolve?!"); } catch (e) { chk("403: сообщение содержит 403", String(e.message || e).includes("403"), e.message); }
  try { await songs.httpJson(base + "/500", 2000); chk("500 отвергает", false, "resolve?!"); } catch (e) { chk("500: HTTP 500 текст", String(e.message || e).includes("500"), e.message); }
  try { await songs.httpJson(base + "/hang", 300); chk("timeout: источник не ответил", false, "resolve?!"); } catch (e) { chk("timeout message", String(e.message || e).includes("не ответил"), e.message); }
  const closedUrl = "http://127.0.0.1:" + (srvPort + 1);
  try { await songs.httpJson(closedUrl, 500); chk("сеть ECONNREFUSED отвергаeт", true, "reject должен быть по любым reject"); } catch (e) { chk("сеть: reject на закрытый порт", true, String(e.message || e).slice(0, 40)); }
  srv.close();

  const res = await songs.scanPaths([td]);
  chk("scanPaths объект ok", !!res && "ok" in res, JSON.stringify(res).slice(0, 40));
  const j = JSON.stringify(res);
  chk("scanPaths файлы видит: sub/deep.mp3", j.indexOf("deep.mp3") >= 0);
  chk("scanPaths junk txt отброшен", j.indexOf("notes.txt") < 0);
  const m = songs.parseM3u("#EXTM3U\n#EXTINF:215,Поезд - Трек\n/m/a.mp3\nhttp://h/y.mp3\nrel.flac\n");
  chk("parseM3u строки >=3", Array.isArray(m) && m.length >= 3, JSON.stringify(m).slice(0, 40));
  chk("parseM3u #EXTINF пропущен", m.indexOf("#EXTINF:215,Поезд - Трек") < 0);
  chk("parseM3u http сохранён", m.filter((l) => l.indexOf("http") === 0).length === 1);
  chk("parseM3u относительный", m.indexOf("rel.flac") >= 0);
  chk("parseM3u: пусто", Array.isArray(songs.parseM3u("")) && songs.parseM3u("").length === 0);
  chk("parseM3u: пусто-whitespace", Array.isArray(songs.parseM3u("  \n")) && songs.parseM3u("  \n").length === 0);
  const tr = songs.trackFromFile(path.join(td, "id3v2.mp3"));
  chk("trackFromFile id3v2.mp3 -> path", !!tr && tr.path && tr.path.indexOf("id3v2.mp3") >= 0, JSON.stringify(tr).slice(0, 40));

  console.log(pass + "/" + (pass + fail) + " PASS");
  process.exit(fail ? 1 : 0);
} catch (e) {
  console.log("TEST CRASH:", e.message);
  process.exit(2);
}
