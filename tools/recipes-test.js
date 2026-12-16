const r = require("../launcher/tools/recipes");
const toolset = require("../launcher/tools");
const cases = [
  "топ 100 русской кухни",
  "топ 50 блюд японской кухни",
  "есть курица, рис, лук — что приготовить",
  "в холодильнике картошка, капуста, морковь, мясо",
  "рецепт борща",
  "как приготовить плов",
  "топ 10 десертов русской кухни",
  "покажи напитки",
];
for (const c of cases) {
  console.log("IN :", c);
  console.log("REQ:", JSON.stringify(toolset.parseRecipeRequest(c)));
  console.log("---");
}
console.log("всего блюд:", r.count());
console.log("=== топ 5 русской ===");
console.log(r.run({ cuisine: "ru", top: 5 }));
console.log("=== подбор ===");
console.log(r.run({ ingredients: "курица, рис, лук, морковь" }));
console.log("=== рецепт ===");
console.log(r.run({ dish: "борщ" }));
