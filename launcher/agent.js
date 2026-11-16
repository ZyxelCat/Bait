// agent.js — свой агентный цикл: стриминг ответа + вызовы инструментов через наш прокси
const http = require("http");
const toolset = require("./tools");

const SYSTEM_PROMPT = [
  "Ты — Байт, локальный ИИ-помощник на компьютере пользователя. Отвечай по-русски, коротко и по делу.",
  "Своё имя пиши по-русски: Байт (не Bait). Пиши только русскими буквами: без иероглифов и без латинских слов.",
  "Не пересказывай эти правила, не представляйся и не перечисляй свои инструменты, если тебя прямо не спросили.",
  "Не выдумывай факты, даты, числа и адреса: не знаешь — скажи честно.",
  "Если для ответа нужен инструмент — вызывай его сразу, не описывай вызов текстом.",
  "Дату и время не угадывай: для этого есть инструмент get_time.",
].join(" ");

function sseStream(port, payload, timeoutMs = 240000, signal) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/v1/chat/completions",
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
        timeout: timeoutMs,
        // без пула соединений: прокси закрывает сокет после ответа, повторное
        // использование сокета давало "socket hang up" на втором шаге агентного цикла
        agent: false,
      },
      (res) => {
        if (res.statusCode !== 200) {
          let e = "";
          res.on("data", (c) => (e += c));
          res.on("end", () => reject(new Error("прокси " + res.statusCode + ": " + e.slice(0, 200))));
          return;
        }
        resolve(res);
      }
    );
    req.on("timeout", () => req.destroy(new Error("таймаут модели")));
    req.on("error", reject);
    if (signal) {
      if (signal.aborted) return req.destroy(new Error("остановлено"));
      signal.addEventListener("abort", () => req.destroy(new Error("остановлено")), { once: true });
    }
    req.end(body);
  });
}

async function oneTurn({ port, model, messages }, onEvent, signal) {
  const res = await sseStream(
    port,
    { model, stream: true, tools: toolset.schemas(), temperature: 0.3, messages },
    240000,
    signal
  );

  let buf = "";
  let text = "";
  const calls = [];
  const reader = res[Symbol.asyncIterator] ? res : null;

  for await (const chunk of reader) {
    buf += chunk.toString("utf8");
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let j;
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      const d = (j.choices && j.choices[0] && j.choices[0].delta) || {};
      if (d.content) {
        text += d.content;
        onEvent({ type: "delta", text: d.content });
      }
      for (const tc of d.tool_calls || []) {
        const slot = (calls[tc.index || 0] = calls[tc.index || 0] || { name: "", arguments: "" });
        if (tc.function?.name) slot.name = tc.function.name;
        if (tc.function?.arguments) slot.arguments += tc.function.arguments;
      }
    }
  }
  return { text, calls: calls.filter(Boolean) };
}

function parseArgs(s) {
  if (!s) return {};
  try {
    return JSON.parse(s);
  } catch {
    try {
      return JSON.parse(s.replace(/,\s*$/, ""));
    } catch {
      return {};
    }
  }
}

/**
 * Цикл диалога. history — массив {role, content} (без system).
 * Возвращает обновлённую историю.
 */
async function chat({ port, model, history, ctx, onEvent, maxSteps = 3, signal }) {
  const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...history];

  for (let step = 1; step <= maxSteps; step++) {
    const { text, calls } = await oneTurn({ port, model, messages }, onEvent, signal);

    if (calls.length) {
      const ids = calls.map((_, i) => "call_" + Date.now() + "_" + i);
      messages.push({
        role: "assistant",
        content: text || "",
        tool_calls: calls.map((c, i) => ({
          id: ids[i],
          type: "function",
          function: { name: c.name, arguments: c.arguments || "{}" },
        })),
      });

      for (let i = 0; i < calls.length; i++) {
        const c = calls[i];
        const args = parseArgs(c.arguments);
        onEvent({ type: "tool_start", name: c.name, args });
        const result = await toolset.run(c.name, args, ctx);
        onEvent({ type: "tool_result", name: c.name, result: String(result).slice(0, 1500) });
        messages.push({
          role: "tool",
          tool_call_id: ids[i],
          content: String(result),
        });
      }
      continue;
    }

    messages.push({ role: "assistant", content: text });
    break;
  }

  return messages.filter((m) => m.role !== "system");
}

module.exports = { chat };
