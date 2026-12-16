const names = ["Казани", "Казан", "Казань", "Москве", "Москва", "Питер", "СПб", "Санкт-Петербург", "Сочи", "Новосибирске", "Екатеринбург", "Нью-Йорк", "Лондоне", "Токио"];

(async () => {
  const out = [];
  for (const n of names) {
    const u = "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(n) + "&count=2&language=ru&format=json";
    try {
      const j = await (await fetch(u)).json();
      const list = (j.results || []).map((r) => `${r.name}|${r.country_code}|${r.latitude.toFixed(2)}|${r.longitude.toFixed(2)}`);
      out.push(`${n} => ${list.length ? list.join(" ; ") : "ПУСТО"}`);
    } catch (e) {
      out.push(`${n} => FAIL ${e.message}`);
    }
  }
  console.log(out.join("\n"));
})();
