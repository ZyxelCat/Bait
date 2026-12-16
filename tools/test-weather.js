const os = require("os");
const path = require("path");
const fs = require("fs");
const t = require("C:/BaitDev/launcher/tools/index.js");

const dir = path.join(os.tmpdir(), "bait-weather-test");
fs.mkdirSync(dir, { recursive: true });
const ctx = { dataRoot: dir };

(async () => {
  for (const city of ["Казани", "Москва", "Питер", "Лондоне", "Нью-Йорке", "Новосибирске"]) {
    const r = await t.run("weather", { city }, ctx);
    console.log("=== " + city + "\n" + r + "\n");
  }
  console.log("=== без города (последний):\n" + (await t.run("weather", {}, ctx)));
  console.log("\nlastCity:", t.weatherLastCity(ctx));
  console.log("awaiting:", t.weatherAwaitingCity(ctx));
})();
