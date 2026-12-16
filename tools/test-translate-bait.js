const http = require("http");
const body = JSON.stringify({
  model: "qwen3-1.7b",
  stream: false,
  temperature: 0.3,
  messages: [
    {
      role: "system",
      content:
        "РўС‹ вЂ” Р‘Р°Р№С‚, Р»РѕРєР°Р»СЊРЅС‹Р№ РР-РїРѕРјРѕС‰РЅРёРє РЅР° РєРѕРјРїСЊСЋС‚РµСЂРµ РїРѕР»СЊР·РѕРІР°С‚РµР»СЏ. РћС‚РІРµС‡Р°Р№ РїРѕ-СЂСѓСЃСЃРєРё, РєРѕСЂРѕС‚РєРѕ Рё РїРѕ РґРµР»Сѓ. РџРёС€Рё С‚РѕР»СЊРєРѕ СЂСѓСЃСЃРєРёРјРё Р±СѓРєРІР°РјРё: Р±РµР· РёРµСЂРѕРіР»РёС„РѕРІ Рё Р±РµР· Р»Р°С‚РёРЅСЃРєРёС… СЃР»РѕРІ. РќРµ РІС‹РґСѓРјС‹РІР°Р№ С„Р°РєС‚С‹." +
        " РџРѕР»СЊР·РѕРІР°С‚РµР»СЊ СЃРєР°Р·Р°Р» РїРѕ-Р°РЅРіР»РёР№СЃРєРё. РЎРЅР°С‡Р°Р»Р° РїРµСЂРµРІРµРґРё РµРіРѕ С„СЂР°Р·Сѓ РЅР° СЂСѓСЃСЃРєРёР№ Рё РЅР°С‡РЅРё РѕС‚РІРµС‚ СЃРѕ СЃР»РѕРІР° В«РџРµСЂРµРІРѕРґ:В», Р·Р°С‚РµРј РєРѕСЂРѕС‚РєРѕ РѕС‚РІРµС‚СЊ РїРѕ-СЂСѓСЃСЃРєРё. РќРёРєРѕРіРґР° РЅРµ РѕС‚РІРµС‡Р°Р№ РїРѕ-Р°РЅРіР»РёР№СЃРєРё.",
    },
    { role: "user", content: "translate this - cat going home" },
  ],
});
const req = http.request(
  { hostname: "127.0.0.1", port: 11446, path: "/v1/chat/completions", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }, timeout: 240000 },
  (res) => {
    let d = "";
    res.on("data", (c) => (d += c));
    res.on("end", () => {
      try {
        const j = JSON.parse(d);
        console.log("ANSWER:", (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || d.slice(0, 500));
      } catch {
        console.log("RAW:", d.slice(0, 800));
      }
    });
  }
);
req.on("error", (e) => console.log("ERR", e.message));
req.end(body);

