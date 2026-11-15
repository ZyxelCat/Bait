// agent-selftest.js — проверка агентного цикла без окна
const { config, ensureDirs } = require("./config");
const { Engine } = require("./engine");
const agent = require("./agent");

ensureDirs();

(async () => {
  const e = new Engine(config, {
    status: (s) => console.log(`[status] ${s.text}`),
    log: (l) => {},
    crash: (c) => console.log("[crash]", c),
  });

  try {
    const port = await e.startEngine();
    await e.warmup();
    const proxyPort = await e.startProxy();
    console.log(`движок ${port}, прокси ${proxyPort}\n`);

    let history = [];
    const questions = ["Который сейчас час?", "Сколько стоит биткоин и эфир?", "Найди в памяти, где лежит прокси"];

    for (const q of questions) {
      console.log("=== " + q);
      const t0 = Date.now();
      history.push({ role: "user", content: q });
      let answer = "";
      let tools = 0;
      history = await agent.chat({
        port,
        model: config.modelAlias,
        history,
        ctx: { dataRoot: config.dataRoot },
        onEvent: (ev) => {
          if (ev.type === "delta") answer += ev.text;
          if (ev.type === "tool_start") {
            tools++;
            process.stdout.write(`\n  🔧 ${ev.name} ${JSON.stringify(ev.args).slice(0, 120)}\n  → `);
          }
          if (ev.type === "tool_result") process.stdout.write(String(ev.result).replace(/\s+/g, " ").slice(0, 200) + "\n  ");
        },
      });
      console.log("  ответ: " + answer.replace(/\n+/g, " ").slice(0, 300));
      console.log(`  (${Date.now() - t0} мс, инструментов: ${tools})\n`);
    }
  } catch (err) {
    console.log("!!! " + (err.stack || err.message));
  } finally {
    await e.stop();
  }
})();
