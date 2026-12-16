const w = require("C:/BaitDev/launcher/tools/weather.js");

const fakeData = {
  current: {
    temperature_2m: -7,
    apparent_temperature: -11,
    relative_humidity_2m: 84,
    weather_code: 3,
    pressure_msl: 1023,
    wind_speed_10m: 4,
    wind_gusts_10m: 7,
  },
  daily: { sunrise: ["2026-12-09T08:12"], sunset: ["2026-12-09T16:03"] },
  hourly: { time: [], precipitation_probability: [] },
};

(async () => {
  // проверка границ шкалы
  for (const kp of [1, 4.9, 5, 5.5, 6.2, 7, 8.4, 9]) console.log(`Kp ${kp} → ${w.stormLevel(kp)} | ${w.stormLine({ kp, level: w.stormLevel(kp), about: "" })}`);
  const storm = await w.stormNow();
  console.log("\nсейчас:", JSON.stringify(storm));
  console.log("\n" + w.formatAnswer({ name: "Москва" }, fakeData, { name: "Убывающая луна", illum: 67 }, storm));
})();
