// Local health dashboard. On Windows, double-click start-dashboard.bat. Elsewhere: node dashboard.mjs
// Needs Node 18+. No packages to install. Address and token are saved in config.json next to this file.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { exec } from "node:child_process";

const PORT = Number(process.env.PORT ?? 4321);
const DAYS = 14;
const CONFIG = new URL("./config.json", import.meta.url);

function ask(question, hidden) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((done) => {
    rl.question(question, (v) => { rl.close(); if (hidden) process.stdout.write("\n"); done(v.trim()); });
    if (hidden) rl._writeToOutput = () => {};
  });
}

// First run asks two questions and remembers the answers. "--reset" asks again.
async function loadConfig() {
  if (process.env.MCP_URL && process.env.MCP_TOKEN) return { url: process.env.MCP_URL, token: process.env.MCP_TOKEN };
  if (existsSync(CONFIG) && !process.argv.includes("--reset")) return JSON.parse(readFileSync(CONFIG, "utf8"));
  let url;
  while (!url) {
    let typed = await ask("Your Vercel app address (for example my-app.vercel.app): ");
    typed = typed.replace(/^https?:\/\//, "").split("/")[0];
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(typed)) url = `https://${typed}/mcp`;
    else console.log("That does not look like an address. Try again.");
  }
  const token = await ask("Your MCP_HTTP_TOKEN, then Enter (it stays hidden): ", true);
  writeFileSync(CONFIG, JSON.stringify({ url, token }), { mode: 0o600 });
  console.log("Saved to config.json. Run with --reset to change it.");
  return { url, token };
}
const { url: MCP_URL, token: TOKEN } = await loadConfig();

async function tool(name, args) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    signal: AbortSignal.timeout(60000),
  });
  if (res.status === 401) throw new Error("The server rejected the token. Start again with --reset.");
  if (!res.ok) throw new Error(`Server answered ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  const text = body.result.content[0].text;
  if (body.result.isError) throw new Error(text);
  return JSON.parse(text);
}

async function points(dataType, start, end, pageSize) {
  const all = [];
  let pageToken;
  for (let i = 0; i < 60; i++) {
    const page = await tool("get_data_points", { dataType, start, end, pageSize, ...(pageToken ? { pageToken } : {}) });
    all.push(...(page.dataPoints ?? []));
    pageToken = page.nextPageToken;
    if (!pageToken) return all;
  }
  throw new Error(`Too many ${dataType} records to load.`);
}

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const civil = (d) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;

async function collect() {
  const now = new Date();
  const dates = Array.from({ length: DAYS }, (_, i) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - i))));
  const [start, end] = [dates[0], dates.at(-1)];
  const days = Object.fromEntries(dates.map((d) => [d, { date: d, eaten: null, burned: null, steps: null, sleep: null, rhr: null }]));
  const errors = [];
  const part = async (label, fn) => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  const rollup = async (dataType, key, read) => {
    const r = await tool("get_daily_rollup", { dataType, startDate: start, endDate: end });
    for (const p of r.rollupDataPoints) {
      const d = days[civil(p.civilStartTime.date)];
      if (d) d[key] = Math.round(read(p));
    }
  };
  await Promise.all([
    part("Calories burned", () => rollup("total-calories", "burned", (p) => Number(p.totalCalories.kcalSum))),
    part("Steps", () => rollup("steps", "steps", (p) => Number(p.steps.countSum))),
    part("Food", async () => {
      for (const p of await points("nutrition-log", start, end, 80)) {
        const n = p.nutritionLog, d = days[civil(n.interval.civilStartTime.date)];
        if (d && n.energy) d.eaten = (d.eaten ?? 0) + n.energy.kcal;
      }
      for (const d of Object.values(days)) if (d.eaten != null) d.eaten = Math.round(d.eaten);
    }),
    part("Sleep", async () => {
      for (const p of await points("sleep", start, end, 5)) {
        const s = p.sleep;
        const endLocal = new Date(Date.parse(s.interval.endTime) + parseInt(s.interval.endUtcOffset ?? "0") * 1000).toISOString().slice(0, 10);
        const d = days[endLocal];
        if (d && s.summary?.minutesAsleep) d.sleep = (d.sleep ?? 0) + Number(s.summary.minutesAsleep) / 60;
      }
    }),
    part("Resting heart rate", async () => {
      for (const p of await points("daily-resting-heart-rate", start, end, 50)) {
        const v = p.dailyRestingHeartRate, d = days[civil(v.date)];
        if (d) d.rhr = Number(v.beatsPerMinute);
      }
    }),
  ]);
  return { days: Object.values(days), errors, loadedAt: now.toLocaleString() };
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My health</title>
<style>
:root{--bg:#f9f9f7;--card:#fcfcfb;--ink:#0b0b0b;--muted:#62615c;--grid:#e1e0d9;--s1:#2a78d6;--s2:#eb6834}
@media(prefers-color-scheme:dark){:root{--bg:#0d0d0d;--card:#1a1a19;--ink:#fff;--muted:#c3c2b7;--grid:#2c2c2a;--s1:#3987e5;--s2:#d95926}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px system-ui,sans-serif;padding:20px;max-width:980px;margin-inline:auto}
h1{font-size:20px;margin:0}h2{font-size:14px;margin:0 0 8px}p{color:var(--muted)}
.card{background:var(--card);border:1px solid var(--grid);border-radius:10px;padding:14px;margin-top:14px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}.tiles .card b{display:block;font-size:26px}.tiles span{color:var(--muted)}
svg{width:100%;height:auto;display:block}text{fill:var(--muted);font-size:11px}
.key i{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 5px 0 12px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:5px;border-bottom:1px solid var(--grid);text-align:right}td:first-child,th:first-child{text-align:left}
button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid var(--grid);background:var(--card);color:var(--ink);cursor:pointer}
.scroll{overflow-x:auto}
</style></head><body>
<h1>My health, last ${DAYS} days</h1><p id="note">Loading…</p><button onclick="load()">Refresh</button><div id="app"></div>
<script>
const fmt=v=>v==null?"–":Math.round(v).toLocaleString();
const hrs=v=>v==null?"–":Math.floor(Math.round(v*60)/60)+"h "+Math.round(v*60)%60+"m";
const day=d=>d.slice(8)+"/"+d.slice(5,7);
function chart(title,days,series,show){
  const W=900,H=200,L=44,B=22,max=Math.max(1,...days.flatMap(d=>series.map(s=>d[s.key]||0)))*1.1,step=(W-L)/days.length;
  const w=Math.min(24,(step-10)/series.length),y=v=>H-B-v/max*(H-B-10);
  let g="";
  for(const f of [0,.5,1]){const v=max*f/1.1;g+='<line x1="'+L+'" x2="'+W+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="var(--grid)"/><text x="'+(L-6)+'" y="'+(y(v)+4)+'" text-anchor="end">'+show(v)+'</text>'}
  days.forEach((d,i)=>{const x0=L+i*step+(step-w*series.length-2*(series.length-1))/2;
    series.forEach((s,j)=>{const v=d[s.key];if(v==null)return;const x=x0+j*(w+2),top=y(v),h=H-B-top,r=Math.min(4,h,w/2);
      g+='<path fill="var('+s.color+')" d="M'+x+' '+(H-B)+'V'+(top+r)+'Q'+x+' '+top+' '+(x+r)+' '+top+'H'+(x+w-r)+'Q'+(x+w)+' '+top+' '+(x+w)+' '+(top+r)+'V'+(H-B)+'Z"><title>'+day(d.date)+" · "+s.name+": "+show(v)+'</title></path>'});
    g+='<text x="'+(L+i*step+step/2)+'" y="'+(H-6)+'" text-anchor="middle">'+day(d.date)+'</text>'});
  const key=series.length>1?'<div class="key">'+series.map(s=>'<i style="background:var('+s.color+')"></i>'+s.name).join("")+'</div>':"";
  return '<div class="card"><h2>'+title+'</h2>'+key+'<div class="scroll"><svg viewBox="0 0 '+W+' '+H+'" style="min-width:600px">'+g+'</svg></div></div>';
}
const esc=s=>s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
async function load(){
  note.textContent="Loading… this can take a little while.";
  try{
    const r=await fetch("/api");const data=await r.json();if(!r.ok)throw new Error(data.error);
    const days=data.days,t=days.at(-1);
    const tile=(label,v)=>'<div class="card"><span>'+label+'</span><b>'+v+'</b></div>';
    app.innerHTML='<div class="tiles">'+tile("Eaten today (kcal)",fmt(t.eaten))+tile("Burned so far (kcal)",fmt(t.burned))+tile("Steps today",fmt(t.steps))+tile("Slept last night",hrs(t.sleep))+tile("Resting heart rate",fmt(t.rhr))+'</div>'
     +chart("Calories eaten and burned (kcal)",days,[{key:"eaten",name:"Eaten",color:"--s1"},{key:"burned",name:"Burned",color:"--s2"}],fmt)
     +'<p>A day with very little food logged is probably incomplete. Today is still in progress.</p>'
     +chart("Steps",days,[{key:"steps",name:"Steps",color:"--s1"}],fmt)
     +chart("Sleep (hours)",days,[{key:"sleep",name:"Asleep",color:"--s1"}],hrs)
     +chart("Resting heart rate (bpm)",days,[{key:"rhr",name:"Resting heart rate",color:"--s1"}],fmt)
     +'<div class="card scroll"><h2>All numbers</h2><table><tr><th>Date</th><th>Eaten</th><th>Burned</th><th>Steps</th><th>Sleep</th><th>Resting HR</th></tr>'
     +[...days].reverse().map(d=>'<tr><td>'+day(d.date)+'</td><td>'+fmt(d.eaten)+'</td><td>'+fmt(d.burned)+'</td><td>'+fmt(d.steps)+'</td><td>'+hrs(d.sleep)+'</td><td>'+fmt(d.rhr)+'</td></tr>').join("")+'</table></div>';
    note.innerHTML="Loaded "+esc(data.loadedAt)+(data.errors.length?"<br>Could not load: "+esc(data.errors.join("; ")):"");
  }catch(e){note.textContent="Could not load: "+e.message}
}
load();
</script></body></html>`;

createServer(async (req, res) => {
  // Only answer this computer's own browser.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return void res.writeHead(403).end();
  if (req.url === "/") return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
  if (req.url === "/api") {
    try {
      const data = await collect();
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(data));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1", () => {
  const link = `http://localhost:${PORT}`;
  console.log(`Dashboard ready: ${link}  (press Ctrl+C to stop)`);
  if (process.argv.includes("--open") && process.platform === "win32") exec(`start "" "${link}"`);
});
