process.chdir("C:/BaitDev");
const r = require("../launcher/tools/recipes");
const nutrition = require("../launcher/tools/recipes/nutrition");
const history = require("../launcher/tools/recipes/history");

console.log("блюд:", r.count());
const top = r.run({ cuisine: "ru", top: 5, category: "первое" });
console.log("---- top ----\n" + top.slice(0, 400));
const dish = r.findDish("борщ");
console.log("---- рецепт ----\n" + r.formatRecipe(dish));
const sug = r.run({ ingredients: "курица, рис, лук" });
console.log("---- подбор ----\n" + sug.slice(0, 400));

// сколько рецептов получат КБЖУ и историю
const CU = r.CUISINES;
let n = 0, withKbju = 0, withHist = 0;
for (const c of CU) {
  for (const d of r.load(c.key)) {
    n++;
    if (nutrition.format(d.ing)) withKbju++;
    if (history.find(d.name)) withHist++;
  }
}
console.log({ n, withKbju, withHist });
