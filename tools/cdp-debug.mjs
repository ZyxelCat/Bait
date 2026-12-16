const PORT=9223;
const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
const list = await r.json();
console.log(list.map(t=>t.type+" "+t.url).join("\n"));
const page = list.find(t=>t.type==="page" && /index\.html/.test(t.url));
function ev(expr){return new Promise((res,rej)=>{const ws=new WebSocket(page.webSocketDebuggerUrl);ws.onopen=()=>ws.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:expr,returnByValue:true}}));ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id===1){ws.close();res(m.result?.result?.value ?? JSON.stringify(m.result?.exceptionDetails?.text));}};ws.onerror=()=>rej(new Error("ws"));});}
console.log("typeof window.bait =", await ev("typeof window.bait"));
console.log("typeof window.require =", await ev("typeof window.require"));
console.log("location =", await ev("location.href"));
