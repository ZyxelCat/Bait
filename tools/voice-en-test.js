const v = require("../launcher/voice.js");
const cases = [
  "Translate: I am going home.",
  "Translation: cat, dog",
  "I don't know, it's a cat",
  "a cat and an apple",
  "Cat — это кошка, dog — собака.",
];
for (const s of cases) {
  const out = v.numbersToWords(v.cleanForSpeech(s));
  console.log(JSON.stringify(s), "->", JSON.stringify(out));
}
