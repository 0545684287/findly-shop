const shops=[
 ["temu.com","Temu",/-g-(\d+)\.html$/i],
 ["aliexpress.com","AliExpress",/\/item\/(\d+)\.html$/i],
 ["ksp.co.il","KSP",/\/item\/(\d+)\/?$/i],
 ["ivory.co.il","Ivory",/\/catalog\.php$/i],
 ["ace.co.il","ACE",/\/(\d+)\/?$/],
 ["payngo.co.il","מחסני חשמל",/\/(\d+)\.html$/],
 ["lastprice.co.il","LastPrice",/\/p\/(\d+)(?:\/[^/]+)?\/?$/i],
 ["terminalx.com","Terminal X",/\/(w\d+\w*)\/?$/i],
 ["homecenter.co.il","Home Center",/\/products\/([^/]+)\/?$/i]
];
const groups=[shops.slice(0,1),shops.slice(1,2),shops.slice(2)];
export function product(x,group=shops){
 let u;
 try{u=new URL(x.link)}catch{return}
 if(u.protocol!=="https:"||u.username||u.password||u.port||
    typeof x.title!=="string"||!x.title.trim()||/https?:|www\./i.test(x.title)||x.unsafe||x.in_stock===false)return;
 const s=group.find(([d])=>u.hostname===d||u.hostname.endsWith("."+d));
 if(!s)return;
 const [domain,name,re]=s;
 const match=u.pathname.match(re);
 const id=u.searchParams.get("id");
 const ivory=domain==="ivory.co.il";
 if(ivory&&(!match||!/^\d+$/.test(id)))return;
 if(!match&&!(domain==="temu.com"&&/^\/(?:[a-z]{2}\/)?goods\.html$/i.test(u.pathname)&&/^\d+$/.test(u.searchParams.get("goods_id"))))return;
 const key=domain+":"+(ivory?id:match?.[1]||u.searchParams.get("goods_id"));
 u.hash="";
 for(const k of [...u.searchParams.keys()])
  if(/^(utm_|spm$|gclid$|_x_)/i.test(k))u.searchParams.delete(k);
 if(u.href.length>1500)return;
 const rich=x.rich_snippet||{};
 const data=rich.bottom||rich.top||{};
 const price=[x.price,data.detected_extensions?.price,...(Array.isArray(data.extensions)?data.extensions:[])]
  .filter(v=>typeof v==="string"&&v.length<40).find(v=>/^(?:[₪$€£]\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:₪|ILS|USD|EUR))$/i.test(v.trim()));
 const text=name+"\n"+x.title.slice(0,170)+"\n"+
  (price?"מחיר בתוצאה: "+price+" · יש לאמת בחנות":"המחיר זמין לבדיקה בחנות");
 return {key,text,url:u.href,photo:x.thumbnail||x.original};
}
async function search(q,g,key){
 const scope=g.map(s=>"site:"+s[0]).join(" OR ");
 for(const engine of ["google","google_images"]){
  const p=new URLSearchParams({engine,api_key:key,gl:"il",hl:"he",safe:"active",
   q:q+" "+(g.length===1?scope:"("+scope+")")});
  const r=await fetch("https://serpapi.com/search.json?"+p,{
   redirect:"error",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error(String(r.status));
  const j=await r.json();
  if(j.error&&!/no results|hasn.t returned any results/i.test(j.error))throw Error("api");
  const found=new Map();
  for(const x of j.organic_results||j.images_results||[]){
   const a=product(x,g);
   if(a&&!found.has(a.key))found.set(a.key,a);
  }
  if(found.size)return [...found.values()].slice(0,2);
 }
 return [];
}
export default {
 async fetch(req,e,ctx){
  const path=new URL(req.url).pathname;
  if(path==="/"&&req.method==="GET")return new Response("Findly 3");
  if(path!=="/telegram"||req.method!=="POST")return new Response("Missing",{status:404});
  if(!e.WEBHOOK_SECRET||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==e.WEBHOOK_SECRET)
   return new Response("Forbidden",{status:403});
  let m;
  try{m=(await req.json())?.message}catch{return new Response("Invalid JSON",{status:400})}
  if(m?.chat?.type!=="private"||!Number.isSafeInteger(m.chat.id)||typeof m.text!=="string")return new Response("OK");
  const id=m.chat.id,q=(m.text||"").trim();
  async function send(method,body){
   const r=await fetch("https://api.telegram.org/bot"+e.BOT_TOKEN+"/"+method,{
    method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({chat_id:id,...body}),signal:AbortSignal.timeout(4000)});
   if(!r.ok)throw Error("telegram");
  }
  const say=text=>send("sendMessage",{text});
  async function run(){
   if(q==="/id"&&e.OWNER_ID)return say("מזהה הצ׳אט שלך: "+id);
   if(!e.OWNER_ID)return say("מזהה הצ׳אט שלך: "+id+"\nלהפעלה יש להגדיר OWNER_ID ב־Cloudflare.");
   if(String(id)!==String(e.OWNER_ID).trim())return;
   if(!q||q.startsWith("/")||q.length>100)
    return say("Findly 3 · שלח שם מוצר או דגם עד 100 תווים. החיפוש עובר ל־SerpApi.");
   if(!e.SERPAPI_KEY)return say("חסר SERPAPI_KEY");
   const result=await Promise.allSettled(groups.map(g=>search(q,g,e.SERPAPI_KEY.trim())));
   const rows=result.flatMap(r=>r.value||[]);
   const errors=result.filter(r=>r.reason).map(r=>r.reason.message);
   const note=errors.includes("401")?"בדוק את מפתח SerpApi":
    errors.includes("429")?"בדוק את מכסת SerpApi או נסה מאוחר יותר":
    errors.length?"חלק מהחיפושים נכשלו. נסה שוב בהמשך.":"";
   if(!rows.length)return say(note||"לא מצאתי דף מוצר ישיר. נסה שם באנגלית או מספר דגם.");
   for(const a of rows){
    const reply_markup={inline_keyboard:[[{text:"למוצר בחנות",url:a.url}]]};
    let sent=false;
    if(/^https:\/\//.test(a.photo||"")){
     try{await send("sendPhoto",{photo:a.photo,caption:a.text,reply_markup});sent=true}catch{}
    }
    if(!sent)await send("sendMessage",{text:a.text,reply_markup});
    if(a!==rows.at(-1)||note)await new Promise(done=>setTimeout(done,1050));
   }
   if(note)await say(note);
  }
  ctx.waitUntil(run().catch(()=>console.error("Findly delivery failure")));
  return new Response("OK");
 }
};
