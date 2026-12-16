(async () => {
  for (const v of ["казан", "казани", "москв", "лондон"]) {
    const u = "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(v) + "&count=5&language=ru&format=json";
    const j = await (await fetch(u)).json();
    const list = (j.results || []).map((r) => `${r.name}|${r.country_code}|${r.country}|pop=${r.population}`);
    console.log(v, "=>", list.length ? list.join(" ; ") : "ПУСТО");
  }
})();
