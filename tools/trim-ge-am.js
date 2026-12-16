const fs = require("fs");
function trim(file, drop) {
  let s = fs.readFileSync(file, "utf8");
  const lines = s.split(/\r?\n/).filter((l) => !drop.some((d) => l.startsWith('["' + d + '"')));
  fs.writeFileSync(file, lines.join("\r\n"), "utf8");
  delete require.cache[require.resolve(file)];
  const a = require(file);
  const c = {};
  for (const r of a) c[r[1]] = (c[r[1]] || 0) + 1;
  console.log(file, a.length, JSON.stringify(c));
}
trim("C:/BaitDev/launcher/tools/recipes/data/ge-2.js", [
  "Салат из помидоров с базиликом",
  "Салат из огурцов с орехами",
  "Салат из капусты с орехами",
  "Салат из свёклы с чесноком",
  "Салат из шпината с орехами",
]);
trim("C:/BaitDev/launcher/tools/recipes/data/am-2.js", [
  "Салат из капусты с морковью",
  "Отвар шиповника",
]);
