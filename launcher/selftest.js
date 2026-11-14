// selftest.js - проверка лаунчера без окна: движок -> прогрев -> прокси -> запрос с инструментом -> стоп
const { config, ensureDirs } = require("./config");
const { Engine, httpGet, httpPostJson } = require("./engine");

ensureDirs();

const events = {
  status: (s) => console.log(`[status] ${s.step}: ${s.text}`),
  log: (l) => console.log(`[log] ${l}`),
  crash: (c) => console.log(`[crash] ${c.who} code=${c.code}`),
};

const tools = [
  {
    type: "function",
    function: {
      name: "crypto_prices",
      description: "Курсы криптовалют",
      parameters: { type: "object", properties: { coins: { type: "array", items: { type: "string" } } }, required: [] },
    },
  },
];

(async () => {
  const e = new Engine(config, events);
  const t0 = Date.now();
  try {
    const port = await e.startEngine();
    console.log(`\n>>> движок на ${port} за ${Math.round((Date.now() - t0) / 1000)} с`);
    const warmed = await e.warmup();
    console.log(`>>> прогрев: ${warmed ? "ok" : "FAIL"}, всего ${Math.round((Date.now() - t0) / 1000)} с`);
    const proxyPort = await e.startProxy();
    console.log(`>>> прокси на ${proxyPort}`);

    const health = await httpGet(`http://127.0.0.1:${proxyPort}/v1/models`);
    console.log(`>>> /v1/models http=${health.status}`);

    const r = await httpPostJson(
      `http://127.0.0.1:${proxyPort}/v1/chat/completions`,
      {
        model: "qwen3-1.7b",
        stream: false,
        tools,
        messages: [
          { role: "system", content: "Ты Байт. Вызывай инструменты сразу, если они нужны." },
          { role: "user", content: "Сколько стоит биткоин?" },
        ],
      },
      120000
    );
    const called = /"tool_calls"/.test(r.body);
    console.log(`>>> запрос с инструментом: http=${r.status}, tool_calls=${called}`);
    console.log("    " + r.body.slice(0, 220).replace(/\n/g, " "));
    console.log(`\n>>> ИТОГО весь старт: ${Math.round((Date.now() - t0) / 1000)} с`);
  } catch (err) {
    console.log("!!! ОШИБКА: " + err.message);
    process.exitCode = 1;
  } finally {
    await e.stop();
    await new Promise((r) => setTimeout(r, 2500));
    const left = await httpGet(`http://127.0.0.1:${e.port}/health`, 1500);
    console.log(`>>> после остановки движок отвечает: ${left.status === 200 ? "ДА (плохо)" : "нет (хорошо)"}`);
    const leftProxy = await httpGet(`http://127.0.0.1:${e.proxyPort}/v1/models`, 1500);
    console.log(`>>> после остановки прокси отвечает: ${leftProxy.status === 200 ? "ДА (плохо)" : "нет (хорошо)"}`);
  }
})();
