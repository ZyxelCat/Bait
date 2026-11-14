const ORDER = ["engine", "warmup", "proxy", "ready"];
const dot = document.getElementById("dot");
const statusEl = document.getElementById("status");
const subEl = document.getElementById("statusSub");
const portsEl = document.getElementById("ports");
const logEl = document.getElementById("log");
const steps = [...document.querySelectorAll(".step")];

function render(s) {
  statusEl.textContent = s.text || "…";
  statusEl.classList.toggle("err", s.step === "error");
  const idx = ORDER.indexOf(s.step);
  steps.forEach((el) => {
    const i = ORDER.indexOf(el.dataset.step);
    el.classList.toggle("done", idx > i || s.step === "ready");
    el.classList.toggle("active", idx === i && s.step !== "ready" && s.step !== "error");
  });
  dot.className = "dot " + (s.step === "ready" ? "ok" : s.step === "error" ? "bad" : "");
  portsEl.textContent = `движок ${s.port || "—"}, прокси ${s.proxyPort || "—"}`;
  if (s.step === "ready") subEl.textContent = "всё поднято, можно работать";
  if (s.step === "error") subEl.textContent = "нажми «Перезапустить» или открой логи";
}

function addLog(line) {
  logEl.textContent += line + "\n";
  logEl.scrollTop = logEl.scrollHeight;
}

window.bait.onState(render);
window.bait.onLog(addLog);
window.bait.getState().then((s) => {
  render(s);
  (s.log || []).forEach(addLog);
});

document.getElementById("restart").onclick = () => window.bait.restart();
document.getElementById("openLog").onclick = () => window.bait.openLog();
document.getElementById("quit").onclick = () => window.bait.quit();
