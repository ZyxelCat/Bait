const fs = require("fs");
const path = require("path");
const src = "C:/BaitDev/launcher";
const dests = [
  "C:/BaitDev/dist/Bait/resources/app/launcher",
  "C:/BaitDev/dist/BaitPortable/resources/app/launcher",
  path.join(process.env.LOCALAPPDATA || "C:/Users/Bite/AppData/Local", "Bait/resources/app/launcher"),
];
function copyFile(rel) {
  const from = path.join(src, rel);
  if (!fs.existsSync(from)) return console.log("skip (no src)", rel);
  for (const d of dests) {
    const to = path.join(d, rel);
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    } catch (e) {
      console.log("FAIL", to, e.message);
    }
  }
  console.log("copied", rel);
}
function copyDir(rel) {
  const fromDir = path.join(src, rel);
  for (const d of dests) {
    const toDir = path.join(d, rel);
    fs.mkdirSync(toDir, { recursive: true });
    for (const f of fs.readdirSync(fromDir)) {
      const ffrom = path.join(fromDir, f);
      const fto = path.join(toDir, f);
      if (fs.statSync(ffrom).isDirectory()) {
        fs.mkdirSync(fto, { recursive: true });
        for (const g of fs.readdirSync(ffrom)) fs.copyFileSync(path.join(ffrom, g), path.join(fto, g));
      } else {
        fs.copyFileSync(ffrom, fto);
      }
    }
  }
  console.log("copied dir", rel);
}
copyDir("tools/recipes");
copyFile("tools/index.js");
copyFile("tools/univer.js");
copyFile("tools/weather.js");
copyFile("agent.js");
copyFile("main.js");
copyFile("bait.ico");
copyFile("preload.js");
copyFile("voice.js");
copyFile("radio.js");
copyFile("songs.js");
copyFile("alarms.js");
copyFile("files.js");
copyDir("vendor");
copyFile("stress.js");
copyFile("components.js");
copyFile("components.json");
copyFile("ui/app.js");
copyFile("ui/index.html");
copyFile("ui/player-skins.css");
