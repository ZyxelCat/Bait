(() => {
  const src =
    "## Итог\n\n**Жирный** текст и `код()` внутри.\n\n- один\n- два\n\n1. первый\n2. второй\n\n```js\nconst x = 1; // привет\nconsole.log(\"ok\", x + 2);\n```\n\nСсылка: [сайт](https://example.com)\n";
  const el = addMsg("bot", "");
  el.innerHTML = mdRender(src);
  el.removeAttribute("data-test");
  el.dataset.test = "md";
  addSpeakBtn(el, src);
  return {
    html: el.innerHTML.slice(0, 400),
    pre: el.querySelectorAll("pre.code").length,
    lang: el.querySelectorAll("pre.code .lang").length,
    kw: el.querySelectorAll("pre.code .k").length,
    str: el.querySelectorAll("pre.code .s").length,
    com: el.querySelectorAll("pre.code .c").length,
    li: el.querySelectorAll("li").length,
    b: el.querySelectorAll("b").length,
    code: el.querySelectorAll("code").length,
    a: el.querySelectorAll("a[data-href]").length,
    speak: el.querySelectorAll(".speak").length,
  };
})()
