const r = require("C:/BaitDev/launcher/radio.js");
const cases = [
  "включи радио рекорд",
  "включи радио record",
  "включи радио рекорд рок",
  "включи радио рекорд рэп",
  "включи радио джаз",
  "включи радио",
  "включи наше радио",
  "включи европа плюс",
  "дальше",
  "назад",
  "стоп",
  "Stop",
  "Стоп!",
  "Stop.",
  "next",
  "back",
  "louder",
  "quieter",
  "громче",
  "тише",
  "включи радио фуфло",
  "включи какую нибудь музыку",
  "какая погода",
  "расскажи дальше",
];
for (const c of cases) {
  const r1 = r.parseCommand(c);
  console.log(c.padEnd(30), "=>", r1 ? JSON.stringify(r1) : "null");
}
