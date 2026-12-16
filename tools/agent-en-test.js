const agent = require("../launcher/agent.js");
const history = [{ role: "user", content: "translate this cat going home" }];
const t0 = Date.now();
let final = "";
agent
  .chat({
    port: 11445,
    model: "qwen3-1.7b",
    history,
    ctx: {},
    onEvent: (e) => {
      if (e.type === "final") final = e.text;
      if (e.type === "error") console.log("ERR:", e.text);
    },
  })
  .then(() => {
    console.log("looksEnglish:", agent.looksEnglish("translate this cat going home"));
    console.log("SEC:", Math.round((Date.now() - t0) / 1000));
    console.log("ANSWER:", final);
  })
  .catch((e) => console.log("FAIL:", e.message));
