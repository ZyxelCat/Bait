const http = require("http");
const body = JSON.stringify({
  model: "qwen3-1.7b",
  stream: false,
  temperature: 0.3,
  messages: [
    {
      role: "system",
      content:
        "Ты — Байт, локальный ИИ-помощник на компьютере пользователя. Отвечай по-русски, коротко и по делу. Пиши только русскими буквами: без иероглифов и без латинских слов. Не выдумывай факты." +
        " Пользователь сказал по-английски. Сначала переведи его фразу на русский и начни ответ со слова «Перевод:», затем коротко ответь по-русски. Никогда не отвечай по-английски.",
    },
    { role: "user", content: "translate this - cat going home" },
  ],
});
const req = http.request(
  { hostname: "127.0.0.1", port: 11436, path: "/v1/chat/completions", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, timeout: 240000 },
  (res) => {
    let d = "";
    res.on("data", (c) => (d += c));
    res.on("end", () => {
      try {
        const j = JSON.parse(d);
        console.log("ANSWER:", (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || d.slice(0, 500));
      } catch {
        console.log("RAW:", d.slice(0, 800));
      }
    });
  }
);
req.on("error", (e) => console.log("ERR", e.message));
req.end(body);
