// Карта осадков Байта: сетка точек Open-Meteo вокруг выбранного города.
// Данные только по погоде, без внешних ключей и переходов на сторонние сайты.
const weather = require("./tools/weather");

const GRID = 7;          // 7x7 = 49 точек
const STEP_LAT = 0.14;   // ~15 км
const STEP_LON = 0.19;   // ~15 км на широте средней полосы
const HOURS = 12;

function buildGrid(lat, lon) {
  const lats = [];
  const lons = [];
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      lats.push(Number((lat + i * STEP_LAT).toFixed(4)));
      lons.push(Number((lon + j * STEP_LON).toFixed(4)));
    }
  }
  return { lats, lons };
}

async function load(cityName, ctx) {
  const name = String(cityName || "").trim() || weather.lastCity(ctx);
  if (!name) return { ok: false, error: "Укажи город" };
  const found = await weather.geocodeCity(name, ctx);
  if (!found) return { ok: false, error: `Не нашёл город «${name}»` };

  const { lats, lons } = buildGrid(found.lat, found.lon);
  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=" + lats.join(",") +
    "&longitude=" + lons.join(",") +
    "&hourly=precipitation,precipitation_probability,weather_code" +
    "&forecast_hours=" + HOURS + "&timezone=auto";
  let rows;
  try {
    rows = await weather.fetchJson(url, 25000);
  } catch (e) {
    return { ok: false, error: "Не удалось получить карту осадков: " + (e.message || e) };
  }
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "Нет данных осадков" };
  const times = (rows[0].hourly && rows[0].hourly.time || []).slice(0, HOURS);
  const frames = times.map((time, hi) => {
    const cells = [];
    for (let k = 0; k < rows.length; k++) {
      const h = rows[k] && rows[k].hourly;
      if (!h) continue;
      cells.push({
        lat: lats[k],
        lon: lons[k],
        mm: Number((h.precipitation || [])[hi] || 0),
        prob: Number((h.precipitation_probability || [])[hi] || 0),
        code: Number((h.weather_code || [])[hi] || 0),
      });
    }
    return { time, cells };
  });
  return {
    ok: true,
    city: found.name,
    lat: found.lat,
    lon: found.lon,
    stepLat: STEP_LAT,
    stepLon: STEP_LON,
    frames,
  };
}

module.exports = { load, buildGrid };
