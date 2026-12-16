const http = require("http");
function ask(user, system, port, model, path) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ model, stream: false, options: { temperature: 0.3, num_predict: 300 }, messages: [{ role: "system", content: system }, { role: "user", content: user }] });
    const req = http.request(
      { hostname: "127.0.0.1", port, path, method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, timeout: 240000 },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            const j = JSON.parse(d);
            resolve((j.message && j.message.content) || JSON.stringify(j).slice(0, 400));
          } catch {
            resolve("RAW " + d.slice(0, 400));
          }
        });
      }
    );
    req.on("error", (e) => resolve("ERR " + e.message));
    req.on("timeout", () => { req.destroy(); resolve("TIMEOUT"); });
    req.end(body);
  });
}

const sys =
  "Ты — Байт, локальный ИИ-помощник на компьютере пользователя. Отвечай по-русски, коротко и по делу. Пиши только русскими буквами: без иероглифов и без латинских слов. Не выдумывай факты." +
  " Пользователь сказал по-английски. Сначала переведи его фразу на русский и начни ответ со слова «Перевод:», затем коротко ответь по-русски. Никогда не отвечай по-английски.";

(async () => {
  const r = await ask("translate this - cat going home", sys, 11435, "qwen3-1.7b-reasoning-local", "/api/chat");
  console.log("WITH HINT:\n" + r);
})();
