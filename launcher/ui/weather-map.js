// Окно карты осадков Байта: тайлы подложки + пятна осадков по сетке Open-Meteo.
// Выбор города, почасовые кадры и проигрывание — внутри окна, без внешних переходов.
const cityEl = document.getElementById("city");
const findBtn = document.getElementById("find");
const statusEl = document.getElementById("status");
const wrap = document.getElementById("wrap");
const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const prevBtn = document.getElementById("prev");
const nextBtn = document.getElementById("next");
const playBtn = document.getElementById("play");
const timeEl = document.getElementById("time");
const hourEl = document.getElementById("hour");

const Z = 10;
const TILE = 256;
const TILE_URL = (x, y) => `https://a.basemaps.cartocdn.com/light_all/${Z}/${x}/${y}.png`;
const tileCache = new Map();
let data = null;
let frameIdx = 0;
let playTimer = null;

function project(lat, lon, z) {
  const n = Math.pow(2, z);
  const x = ((lon + 180) / 360) * n;
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x: x * TILE, y: y * TILE };
}

function tile(x, y) {
  const key = `${Z}/${x}/${y}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const img = new Image();
  img.onload = () => draw();
  img.onerror = () => { tileCache.set(key, null); };
  tileCache.set(key, img);
  img.src = TILE_URL(x, y);
  return img;
}

function precipColor(cell) {
  const mm = Number(cell.mm) || 0;
  const prob = Number(cell.prob) || 0;
  if (mm < 0.05 && prob < 45) return null;
  const power = Math.max(mm, (prob / 100) * 0.4);
  if (power < 0.3) return "rgba(127,201,232,0.42)";
  if (power < 1.0) return "rgba(78,163,224,0.55)";
  if (power < 3.0) return "rgba(47,127,208,0.68)";
  return "rgba(130,90,220,0.78)";
}

function labelTime(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
  return m ? `${m[3]}.${m[2]}, ${m[4]}` : String(iso || "—");
}

function draw() {
  const dpr = window.devicePixelRatio || 1;
  const W = wrap.clientWidth || 800;
  const H = wrap.clientHeight || 500;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#1c232c";
  ctx.fillRect(0, 0, W, H);
  if (!data || !data.frames || !data.frames.length) return;

  const center = project(data.lat, data.lon, Z);
  const dx = center.x - W / 2;
  const dy = center.y - H / 2;
  const x0 = Math.floor(dx / TILE) - 1;
  const x1 = Math.ceil((dx + W) / TILE) + 1;
  const y0 = Math.floor(dy / TILE) - 1;
  const y1 = Math.ceil((dy + H) / TILE) + 1;
  const maxTile = Math.pow(2, Z) - 1;

  // подложка карты
  for (let tx = x0; tx <= x1; tx++) {
    if (tx < 0 || tx > maxTile) continue;
    for (let ty = y0; ty <= y1; ty++) {
      if (ty < 0 || ty > maxTile) continue;
      const img = tile(tx, ty);
      if (img && img.complete && img.naturalWidth) {
        ctx.drawImage(img, tx * TILE - dx, ty * TILE - dy, TILE, TILE);
      }
    }
  }

  // пятна осадков поверх карты
  const frame = data.frames[frameIdx] || data.frames[0];
  const stepPx = ((data.stepLon || 0.19) / 360) * Math.pow(2, Z) * TILE;
  const radius = Math.max(36, stepPx * 0.62);
  for (const cell of frame.cells || []) {
    const color = precipColor(cell);
    if (!color) continue;
    const p = project(cell.lat, cell.lon, Z);
    const sx = p.x - dx;
    const sy = p.y - dy;
    if (sx < -radius || sy < -radius || sx > W + radius || sy > H + radius) continue;
    const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, radius);
    g.addColorStop(0, color);
    g.addColorStop(0.65, color.replace(/[\d.]+\)$/, "0.22)"));
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // маркер города
  const cx = center.x - dx;
  const cy = center.y - dy;
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#d94b4b";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.font = "600 13px 'Segoe UI', sans-serif";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.strokeText(data.city, cx + 10, cy + 4);
  ctx.fillStyle = "#1a2230";
  ctx.fillText(data.city, cx + 10, cy + 4);

  timeEl.textContent = labelTime(frame.time);
  hourEl.max = String(data.frames.length - 1);
  hourEl.value = String(frameIdx);
}

async function load(city) {
  statusEl.textContent = "Загрузка…";
  try {
    const res = await window.bait.weatherMapData(city);
    if (!res || !res.ok) {
      statusEl.textContent = (res && res.error) || "Не удалось загрузить";
      return;
    }
    data = res;
    frameIdx = 0;
    cityEl.value = res.city;
    statusEl.textContent = `${res.city} · ${res.frames.length} часов`;
    draw();
  } catch (e) {
    statusEl.textContent = "Ошибка: " + (e.message || e);
  }
}

function stopPlay() {
  if (playTimer) { clearInterval(playTimer); playTimer = null; }
  playBtn.textContent = "▶";
  playBtn.classList.remove("on");
}

function step(delta) {
  if (!data || !data.frames.length) return;
  frameIdx = (frameIdx + delta + data.frames.length) % data.frames.length;
  draw();
}

findBtn.onclick = () => load(cityEl.value.trim());
cityEl.onkeydown = (e) => { if (e.key === "Enter") load(cityEl.value.trim()); };
prevBtn.onclick = () => step(-1);
nextBtn.onclick = () => step(1);
hourEl.oninput = () => { frameIdx = Number(hourEl.value) || 0; draw(); };
playBtn.onclick = () => {
  if (playTimer) { stopPlay(); return; }
  playBtn.textContent = "⏸";
  playBtn.classList.add("on");
  playTimer = setInterval(() => step(1), 800);
};
window.addEventListener("resize", () => draw());
window.bait.onWeatherMapCity((city) => { if (city) load(city); });
load("");
