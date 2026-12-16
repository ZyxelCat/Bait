const PORT=9223;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find(t=>t.type==="page" && /index\.html/.test(t.url));
function ev(expr, awaitPromise=false){return new Promise((res,rej)=>{const ws=new WebSocket(page.webSocketDebuggerUrl);ws.onopen=()=>ws.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:expr,returnByValue:true,awaitPromise}}));ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id===1){ws.close();res(m.result?.result?.value ?? m.result?.exceptionDetails?.text ?? JSON.stringify(m.result));}};ws.onerror=()=>rej(new Error("ws"));});}
console.log("getState ->", await ev("window.bait.getState().then(s=>JSON.stringify(s)).catch(e=>'ERR '+e.message)", true));
console.log("проверка подписки ->", await ev("window.__sub === true"));
