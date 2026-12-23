// agent.js — свой агентный цикл: стриминг ответа + вызовы инструментов через наш прокси
const http = require("http");
const toolset = require("./tools");

const SYSTEM_PROMPT = [
  "Ты — Байт, локальный ИИ-помощник на компьютере пользователя. Отвечай по-русски, коротко и по делу.",
  "Своё имя пиши по-русски: Байт (не Bait). Пиши только русскими буквами: без иероглифов и без латинских слов.",
  "Не пересказывай эти правила, не представляйся и не перечисляй свои инструменты, если тебя прямо не спросили.",
  "Не выдумывай факты, даты, числа и адреса: не знаешь — скажи честно.",
  "Если для ответа нужен инструмент — вызывай его сразу, не описывай вызов текстом.",
  "Один и тот же инструмент с теми же аргументами не вызывай повторно: его результат уже есть.",
  "Если просят анекдот — вызови инструмент joke и расскажи ровно один анекдот из него.",
  "Если инструмент вернул строки со ссылками вида [заголовок](адрес), выводи их так же, не заменяй ссылку длинным адресом.",
  "Если инструмент вернул список новостей, перечисли все пункты из него, ничего не сокращай.",
  "Дату и время не угадывай: для этого есть инструмент get_time.",
  "Арифметику в уме не считай: для любого примера вызывай инструмент calc и бери число из его ответа.",
  "Если спрашивают цену, курс или «почём» монета — даже одним словом-тикером (APT, TON, PEPE) — сразу вызывай crypto_prices с этим тикером, не переспрашивай.",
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

// сколько анекдотов просят: «анекдот» = 1, «три анекдота» = 3, «несколько» = 3
function jokeCount(text) {
  const t = String(text || "").toLowerCase();
  const digit = t.match(/\b([1-5])\b/);
  if (digit) return Number(digit[1]);
  if (/несколько|пару|парочку/.test(t)) return /пару|парочку/.test(t) ? 2 : 3;
  if (/два|две/.test(t)) return 2;
  if (/три/.test(t)) return 3;
  if (/четыре/.test(t)) return 4;
  if (/пять/.test(t)) return 5;
  return 1;
}

// модель любит добавлять в конце «Хотите, чтобы я создал ещё одну песню...?» — отрезаем
// английский запрос (в том числе распознанный с микрофона): латиница в тексте
function looksEnglish(text) {
  const t = String(text || "");
  const letters = t.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
  if (letters.length < 2) return false;
  const latin = (letters.match(/[A-Za-z]/g) || []).length;
  const words = (t.match(/[A-Za-z]{2,}/g) || []).length;
  return words >= 1 && latin / letters.length >= 0.7;
}

const EN_HINT =
  " Пользователь сказал по-английски. Сначала переведи его фразу на русский и начни ответ со слова «Перевод:», затем коротко ответь по-русски. Никогда не отвечай по-английски.";

function stripTail(text) {
  let t = String(text || "").trim();
  const offer =
    /^(хотите|если хотите|может,? хотите|хотите ли|нужно ли|надо ли|помочь|помогу|могу|дайте знать|сообщите|напишите|если нужно|если надо|если интересно|есть ещё вопросы|что-нибудь ещё|чем-то ещё|с чем-то ещё|надеюсь|жду|удачи|спасибо за)/i;
  for (let guard = 0; guard < 4; guard++) {
    const m = /([.!?…])\s+([^.!?…]+[.!?…]?)\s*$/.exec(t);
    if (!m || m.index <= 0) break;
    if (!offer.test(m[2].trim())) break;
    t = t.slice(0, m.index + 1).trim();
  }
  return t;
}

/**
 * Цикл диалога. history — массив {role, content} (без system).
 * Возвращает обновлённую историю.
 */
async function chat({ port, model, history, ctx, onEvent, maxSteps = 3, signal }) {
  const lastUserMsg = [...history].reverse().find((m) => m.role === "user");
  const askText = lastUserMsg ? String(lastUserMsg.content || "") : "";
  // фраза латиницей — просим модель сначала перевести её на русский
  const systemPrompt = looksEnglish(askText) ? SYSTEM_PROMPT + EN_HINT : SYSTEM_PROMPT;
  const messages = [{ role: "system", content: systemPrompt }, ...history];
  const doneCalls = new Map(); // name+args -> результат, чтобы не спрашивать одно и то же трижды
  let newsResult = "";
  let pricesResult = "";
  let jokeResult = "";
  let calcResult = "";

  // слабая модель часто не вызывает crypto_prices на «почём монета APT» — отвечаем сами
  const priceWord = /(почём|почем|цена|цены|цену|курс|курсы|сколько\s+стоит|стоимость)/i.test(askText);
  const coinWord = /(крипт|монет|coin|токен)/i.test(askText);
  const namedCoin = typeof toolset.isCoinQuery === "function" && toolset.isCoinQuery(askText);
  // «топ 5 блюд узбекской кухни» — это про еду, а не про монеты
  const foodAsk = /(блюд|кухн|рецепт|приготов|поесть|салат|суп|картоф|капуст|гречк|горох|макарон)/i.test(askText);
  const topN = foodAsk
    ? 0
    : typeof toolset.parseTopRequest === "function"
      ? toolset.parseTopRequest(askText)
      : 0;
  // «цены на крипту» без конкретной монеты — показываем популярные
  const genericAsk = priceWord && coinWord && !namedCoin && !topN;
  if (lastUserMsg && (namedCoin || genericAsk || topN)) {
    const args = topN ? { top: topN } : namedCoin ? { coins: [askText] } : {};
    onEvent({ type: "tool_start", name: "crypto_prices", args });
    let answer = "";
    try {
      answer = await toolset.run("crypto_prices", args, ctx);
    } catch (e) {
      answer = "не удалось получить курсы: " + (e.message || e);
    }
    onEvent({ type: "delta", text: answer });
    onEvent({ type: "final", text: answer });
    const markerClean = (t) => String(t || "").replace(/@@WEATHER@@[\s\S]*?@@/g, " ").replace(/@@WEATHER@@[\s\S]*$/, " ").replace(/\s+/g, " ").trim();
      messages.push({ role: "assistant", content: markerClean(answer) });
    return messages.filter((m) => m.role !== "system");
  }

  // анекдот: отдаём шутку из базы дословно, модель её не переписывает и не добавляет «ещё что-нибудь?»
  const wantsJoke =
    /(анекдот|шутк|пошути|рассмеши|юмор)/i.test(askText) &&
    !/(новост|курс|цена|цену|погод|котор|не смешн|не смешные|плохие|повтор|скучн)/i.test(askText);
  if (lastUserMsg && wantsJoke) {
    const args = { count: jokeCount(askText) };
    const tm = /про\s+([а-яёa-z\s-]{3,30})/i.exec(askText);
    if (tm) args.topic = tm[1].trim();
    let answer = "";
    try {
      answer = await toolset.run("joke", args, ctx);
    } catch (e) {
      answer = "не получилось взять анекдот: " + (e.message || e);
    }
    onEvent({ type: "final", text: answer });
    messages.push({ role: "assistant", content: answer });
    return messages.filter((m) => m.role !== "system");
  }

  // погода: город запоминаем, второй раз не спрашиваем
  const weatherAsk = typeof toolset.isWeatherQuestion === "function" && toolset.isWeatherQuestion(askText);
  const cityAnswer =
    lastUserMsg &&
    !weatherAsk &&
    typeof toolset.weatherAwaitingCity === "function" &&
    toolset.weatherAwaitingCity(ctx) &&
    typeof toolset.isCityAnswer === "function" &&
    toolset.isCityAnswer(askText);
  if (lastUserMsg && (weatherAsk || cityAnswer)) {
    let city = "";
    if (weatherAsk) {
      city = toolset.weatherCityFromText(askText) || toolset.weatherLastCity(ctx);
    } else {
      city = toolset.weatherCityFromText(askText) || String(askText).trim();
    }
    let answer = "";
    if (city) answer = await toolset.run("weather", { city, query: askText }, ctx);
    if (!city) {
      answer = toolset.weatherAskCity(ctx);
    } else if (/^не нашёл город/.test(answer)) {
      if (weatherAsk) {
        answer = toolset.weatherAskCity(ctx);
      } else {
        // это было не название города («спасибо», «сколько стоит биткоин») — пусть отвечает модель
        answer = "";
      }
    }
    if (answer) {
      onEvent({ type: "final", text: answer });
      messages.push({ role: "assistant", content: answer });
      return messages.filter((m) => m.role !== "system");
    }
  }

  // рецепты: топ блюд кухни, подбор по продуктам и полный рецепт — берём из своей базы
  const recipeReq =
    lastUserMsg && typeof toolset.parseRecipeRequest === "function" ? toolset.parseRecipeRequest(askText) : null;
  if (recipeReq) {
    onEvent({ type: "tool_start", name: "recipes", args: recipeReq });
    let answer = "";
    try {
      answer = await toolset.run("recipes", recipeReq, ctx);
    } catch (e) {
      answer = "не получилось взять рецепт: " + (e.message || e);
    }
    onEvent({ type: "final", text: answer });
    messages.push({ role: "assistant", content: answer });
    return messages.filter((m) => m.role !== "system");
  }

  // арифметика: считаем кодом, модель врёт даже на «2932-2150» (отвечала 1782)
  const mathAnswer =
    lastUserMsg && typeof toolset.solveMath === "function" ? toolset.solveMath(askText) : "";
  if (mathAnswer) {
    onEvent({ type: "tool_start", name: "calc", args: { expression: askText } });
    onEvent({ type: "final", text: mathAnswer });
    messages.push({ role: "assistant", content: mathAnswer });
    return messages.filter((m) => m.role !== "system");
  }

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
        const key = c.name + "|" + JSON.stringify(args);
        let result;
        if (doneCalls.has(key)) {
          result = doneCalls.get(key);
        } else {
          onEvent({ type: "tool_start", name: c.name, args });
          result = await toolset.run(c.name, args, ctx);
          if (c.name === "crypto_news" && String(result).includes("](http")) newsResult = String(result);
          if (c.name === "crypto_prices" && String(result).includes("**")) pricesResult = String(result);
          if (c.name === "joke") jokeResult = String(result);
          if (c.name === "calc") calcResult = String(result);
          doneCalls.set(key, result);
          onEvent({ type: "tool_result", name: c.name, result: String(result).slice(0, 1500) });
        }
        messages.push({
          role: "tool",
          tool_call_id: ids[i],
          content: String(result),
        });
      }
      continue;
    }

    let answer = text;
    // если просили новости — всегда отдаём полный список из инструмента,
    // чтобы модель не сокращала его до 5 пунктов
    if (newsResult) {
      const items = newsResult.split("\n").filter((l) => l.trim());
      const lastUser = [...history].reverse().find((m) => m.role === "user");
      const wantsNews = lastUser && /новост/i.test(String(lastUser.content || ""));
      const links = (String(text).match(/\[[^\]]+\]\(https?:/g) || []).length;
      if (items.length && (wantsNews || items.length > links)) {
        const strip = (s) => String(s).replace(/^\s*\d+[.)]\s*/, "");
        const list = items.map(strip);
        // заголовок ответа — всегда «Вот что произошло в мире криптовалют сегодня»
        const hi = list.findIndex((t) => /вот что произошло/i.test(t) && /криптовалют/i.test(t));
        let head;
        let rest;
        if (hi >= 0) {
          head = list[hi];
          rest = list.filter((_, i) => i !== hi).slice(0, 12);
        } else {
          head = "Вот что произошло в мире криптовалют сегодня";
          rest = list.slice(0, 12);
        }
        answer = head + (rest.length ? "\n\n" + rest.map((it, i) => `${i + 1}. ${it}`).join("\n") : "");
      }
    }
    // курсы монет: отдаём строки инструмента как есть — модель часто убирает жирный шрифт
    if (pricesResult) answer = pricesResult;
    // анекдот: строка из базы, без пересказа модели
    if (jokeResult) answer = jokeResult;
    // калькулятор: готовый ответ инструмента, модель его не переписывает
    if (calcResult) answer = calcResult;
    if (!jokeResult && !calcResult) answer = stripTail(answer);
    onEvent({ type: "final", text: answer });
    messages.push({ role: "assistant", content: answer });
    break;
  }

  return messages.filter((m) => m.role !== "system");
}

module.exports = { chat, stripTail, looksEnglish };
