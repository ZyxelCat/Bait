const r = require("C:/BaitDev/launcher/tools/recipes/index.js");
const cases = [
  "топ 100 корейской кухни",
  "топ 20 французской кухни",
  "рецепт хинкали",
  "как приготовить пад тай",
  "что приготовить из рыбы",
  "есть картофель, капуста, морковь",
  "топ 15 первых грузинской кухни",
  "топ 10 напитков вьетнамской кухни",
  "топ 5 десертов малазийской кухни",
];
for (const c of cases) {
  const req = r.parseRequest(c);
  console.log("IN :", c);
  console.log("REQ:", JSON.stringify(req));
  const out = req ? r.run(req) : null;
  if (out) console.log(out.split("\n").slice(0, 6).join("\n"));
  console.log("---");
}
