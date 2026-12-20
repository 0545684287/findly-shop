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
   redirect:"manual",signal:AbortSignal.timeout(7000)});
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
export const VERSION="3.1.0";
const TG="https://api.telegram.org/bot";
// לוג מובנה: אף פעם לא כולל סודות או טקסט חיפוש של משתמשים
function log(event,data={}){console.log(JSON.stringify({app:"findly",v:VERSION,event,...data}))}
function scrub(msg,e){
 let s=String(msg||"");
 for(const k of ["BOT_TOKEN","WEBHOOK_SECRET","SERPAPI_KEY"])
  if(e?.[k]&&String(e[k]).trim())s=s.split(String(e[k]).trim()).join("[redacted]");
 return s.slice(0,300);
}
async function tg(e,method,body,timeout=4000){
 const r=await fetch(TG+String(e.BOT_TOKEN||"").trim()+"/"+method,{
  method:"POST",redirect:"manual",headers:{"Content-Type":"application/json"},
  body:JSON.stringify(body||{}),signal:AbortSignal.timeout(timeout)});
 let j={};
 try{j=await r.json()}catch{}
 if(!r.ok||j.ok===false)
  throw Error("telegram "+method+" "+r.status+(j.description?" "+scrub(j.description,e):""));
 return j.result;
}
const yn=v=>v?"✅":"❌";
export async function status(e,origin){
 const lines=["Findly "+VERSION+" · אבחון"];
 lines.push("משתנים: BOT_TOKEN "+yn(e.BOT_TOKEN)+" · WEBHOOK_SECRET "+yn(e.WEBHOOK_SECRET)+
  " · SERPAPI_KEY "+yn(e.SERPAPI_KEY)+" · OWNER_ID "+yn(e.OWNER_ID));
 if(e.OWNER_ID&&!/^\d+$/.test(String(e.OWNER_ID).trim()))lines.push("⚠️ OWNER_ID אינו מספר תקין");
 if(e.BOT_TOKEN){
  try{const me=await tg(e,"getMe",{});lines.push("טלגרם: ✅ @"+me.username)}
  catch(x){lines.push("טלגרם: ❌ "+scrub(x.message,e))}
  try{
   const w=await tg(e,"getWebhookInfo",{});
   const want=origin+"/telegram";
   lines.push("Webhook: "+(w.url===want?"✅ כתובת תקינה":"❌ כתובת שונה: "+(w.url||"לא מוגדר")));
   lines.push("ממתינות: "+(w.pending_update_count||0)+(w.last_error_message?
    "\nשגיאה אחרונה בטלגרם: "+scrub(w.last_error_message,e)+" ("+new Date(w.last_error_date*1000).toISOString()+")":" · אין שגיאות"));
  }catch(x){lines.push("Webhook: ❌ "+scrub(x.message,e))}
 }
 if(e.SERPAPI_KEY){
  try{
   const r=await fetch("https://serpapi.com/account.json?"+new URLSearchParams({api_key:String(e.SERPAPI_KEY).trim()}),
    {redirect:"manual",signal:AbortSignal.timeout(5000)});
   if(!r.ok)throw Error(String(r.status));
   const a=await r.json();
   lines.push("SerpApi: ✅ נותרו "+(a.total_searches_left??a.plan_searches_left??"?")+" חיפושים");
  }catch(x){lines.push("SerpApi: ❌ "+(x.message==="401"?"מפתח לא תקין":scrub(x.message,e)))}
 }
 return lines.join("\n");
}
export default {
 async fetch(req,e,ctx){
  const url=new URL(req.url),path=url.pathname;
  if(path==="/"&&req.method==="GET")return new Response("Findly 3");
  if(path==="/health"&&req.method==="GET")
   return Response.json({ok:true,version:VERSION}); // ציבורי ומינימלי: בלי סודות ובלי הגדרות
  if(path!=="/telegram"||req.method!=="POST")return new Response("Missing",{status:404});
  if(!e.WEBHOOK_SECRET){log("webhook_rejected",{reason:"WEBHOOK_SECRET missing in env"});return new Response("Forbidden",{status:403})}
  if(req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==e.WEBHOOK_SECRET){
   log("webhook_rejected",{reason:"secret header mismatch or missing"});
   return new Response("Forbidden",{status:403});
  }
  let m;
  try{m=(await req.json())?.message}catch{log("invalid_json");return new Response("Invalid JSON",{status:400})}
  if(m?.chat?.type!=="private"||!Number.isSafeInteger(m.chat.id)||typeof m.text!=="string"){
   log("update_ignored",{hasMessage:!!m,chatType:m?.chat?.type||null});
   return new Response("OK");
  }
  const id=m.chat.id,q=(m.text||"").trim();
  const cmd=q.startsWith("/")?q.split(/[\s@]/)[0].toLowerCase():null;
  log("update",{cmd,len:q.length});
  const send=(method,body)=>tg(e,method,{chat_id:id,...body});
  const say=text=>send("sendMessage",{text});
  const isOwner=!!e.OWNER_ID&&String(id)===String(e.OWNER_ID).trim();
  async function run(){
   if(cmd==="/id")return say("מזהה הצ׳אט שלך: "+id);
   if(!e.OWNER_ID)return say("מזהה הצ׳אט שלך: "+id+"\nלהפעלה יש להגדיר OWNER_ID ב־Cloudflare.");
   if(!isOwner){
    if(cmd==="/start")return say("Findly נמצא כרגע בשלב בדיקות פרטי.");
    return;
   }
   if(cmd==="/status")return say(await status(e,url.origin));
   if(cmd==="/start")return say("ברוך הבא ל־Findly 🛍\nשלח שם מוצר בעברית או באנגלית ואחפש לך אותו ב־Temu, AliExpress ובחנויות בישראל.\n/status – אבחון המערכת\n/id – מזהה הצ׳אט שלך");
   if(!q||cmd||q.length>100)
    return say("Findly "+VERSION+" · שלח שם מוצר או דגם עד 100 תווים.");
   if(!e.SERPAPI_KEY)return say("חסר SERPAPI_KEY ב־Cloudflare. שלח /status לאבחון.");
   const result=await Promise.allSettled(groups.map(g=>search(q,g,e.SERPAPI_KEY.trim())));
   const rows=result.flatMap(r=>r.value||[]);
   const errors=result.filter(r=>r.reason).map(r=>r.reason.message);
   if(errors.length)log("search_errors",{errors:errors.map(x=>scrub(x,e))});
   const note=errors.includes("401")?"בדוק את מפתח SerpApi":
    errors.includes("429")?"בדוק את מכסת SerpApi או נסה מאוחר יותר":
    errors.length?"חלק מהחיפושים נכשלו. נסה שוב בהמשך. (/status לאבחון)":"";
   if(!rows.length)return say(note||"לא מצאתי דף מוצר ישיר. נסה שם באנגלית או מספר דגם.");
   for(const a of rows){
    const reply_markup={inline_keyboard:[[{text:"למוצר בחנות",url:a.url}]]};
    let sent=false;
    if(/^https:\/\//.test(a.photo||"")){
     try{await send("sendPhoto",{photo:a.photo,caption:a.text,reply_markup});sent=true}
     catch(x){log("photo_failed",{error:scrub(x.message,e)})}
    }
    if(!sent)await send("sendMessage",{text:a.text,reply_markup});
    if(a!==rows.at(-1)||note)await new Promise(done=>setTimeout(done,1050));
   }
   if(note)await say(note);
  }
  ctx.waitUntil(run().catch(async x=>{
   const msg=scrub(x?.message,e);
   log("delivery_failure",{error:msg});
   if(isOwner)try{await say("אירעה שגיאה: "+msg+"\nשלח /status לאבחון.")}catch{}
  }));
  return new Response("OK");
 }
};
