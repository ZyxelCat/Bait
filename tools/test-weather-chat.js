const os = require("os");
const path = require("path");
const fs = require("fs");
const agent = require("C:/BaitDev/launcher/agent.js");

const dir = path.join(os.tmpdir(), "bait-weather-chat");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const ctx = { dataRoot: dir };

function run(history) {
  let final = "";
  return agent
    .chat({ port: 1, model: "x", history, ctx, onEvent: (e) => { if (e.type === "final") final = e.text; } })
    .then((h) => ({ final, h }))
    .catch((e) => ({ final: "ОШИБКА: " + e.message, h: history }));
}

(async () => {
  let h = [{ role: "user", content: "какая погода" }];
  let r = await run(h);
  console.log("1) «какая погода» =>\n" + r.final + "\n");

  h = [...r.h, { role: "user", content: "Казань" }];
  r = await run(h);
  console.log("2) «Казань» =>\n" + r.final + "\n");

  h = [...r.h, { role: "user", content: "а погода?" }];
  r = await run(h);
  console.log("3) «а погода?» (без города) =>\n" + r.final + "\n");

  h = [{ role: "user", content: "погода в Питере" }];
  r = await run(h);
  console.log("4) «погода в Питере» =>\n" + r.final + "\n");

  h = [{ role: "user", content: "сколько стоит биткоин" }];
  r = await run(h);
  console.log("5) «сколько стоит биткоин» (не погода) => final пустой?", JSON.stringify(r.final));
})();
