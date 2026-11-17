// Проверка офисных инструментов без окна: node tools\univer-test.js
const u = require("C:/BaitDev/launcher/tools/univer.js");

(async () => {
  const t0 = Date.now();
  const s = await u.sheet({
    name: "Тест-проверка",
    headers: ["Товар", "Цена", "Дата"],
    rows: [
      ["Хлеб", "50", "16.11.2026"],
      ["Сыр", "300", "17.11.2026"],
    ],
  });
  console.log("--- sheet ---");
  console.log(s);

  const d = await u.doc({
    name: "Тест-проверка",
    title: "Проверка документов",
    paragraphs: ["Первый абзац текста.", "Второй абзац текста."],
    bullets: ["Пункт один", "Пункт два"],
  });
  console.log("--- doc ---");
  console.log(d);

  const r = await u.read({ file: "C:/Users/Bite/Documents/Office/Тест-проверка.xlsx" });
  console.log("--- read ---");
  console.log(r);

  console.log("--- всего секунд:", Math.round((Date.now() - t0) / 100) / 10);
})();
