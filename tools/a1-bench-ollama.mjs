// a1-bench-ollama.mjs - замер Ollama на том же промпте (для сравнения с llama-server)
const sys =
  "Ты — Байт. Отвечай по-русски." +
  Array.from({ length: 60 }, (_, i) => `\n- правило ${i + 1}: инструменты вызываются сразу, числа цифрами`).join("");

const t0 = Date.now();
const r = await fetch("http://127.0.0.1:11435/api/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model: "qwen3-1.7b-reasoning-local",
    stream: false,
    think: false,
    messages: [
      { role: "system", content: sys },
      { role: "user", content: "Напомни коротко, что ты умеешь." },
    ],
    options: { num_predict: 120 },
  }),
  signal: AbortSignal.timeout(240000),
});
const j = await r.json();
const ms = Date.now() - t0;
const pms = (j.prompt_eval_duration || 0) / 1e6;
const ems = (j.eval_duration || 0) / 1e6;
console.log(`OLLAMA: всего ${ms} ms | prompt ${j.prompt_eval_count} ток за ${Math.round(pms)} ms = ${Math.round((j.prompt_eval_count || 0) / (pms / 1000))} ток/с`);
console.log(`        ответ ${j.eval_count} ток за ${Math.round(ems)} ms = ${Math.round((j.eval_count || 0) / (ems / 1000))} ток/с`);
console.log("        текст: " + String(j.message?.content || "").replace(/\n/g, " ").slice(0, 150));
