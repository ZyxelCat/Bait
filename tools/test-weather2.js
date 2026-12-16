const os = require("os");
const path = require("path");
const fs = require("fs");
const w = require("C:/BaitDev/launcher/tools/weather.js");

const dir = path.join(os.tmpdir(), "bait-weather-test2");
fs.mkdirSync(dir, { recursive: true });
const ctx = { dataRoot: dir };

(async () => {
  const r1 = await w.run({ city: "Казани" }, ctx);
  console.log("Казани:\n" + r1 + "\n");
  const st = JSON.parse(fs.readFileSync(path.join(dir, "weather.json"), "utf8"));
  console.log("state:", JSON.stringify(st.lastCity));
  console.log("cities:", JSON.stringify(st.cities, null, 1).slice(0, 800));
})();
