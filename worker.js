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

// ---- השוואת מחירים: Google Shopping + Immersive Product (SerpApi) ----
const txt=(v,n=60)=>typeof v==="string"?v.replace(/[\u0000-\u001f]/g," ").trim().slice(0,n):"";
const num=v=>typeof v==="number"&&Number.isFinite(v)?v:undefined;
async function serp(params,key){
 const r=await fetch("https://serpapi.com/search.json?"+new URLSearchParams({...params,api_key:key}),
  {redirect:"manual",signal:AbortSignal.timeout(9000)});
 if(!r.ok)throw Error(String(r.status));
 const j=await r.json();
 if(j.error&&!/no results|hasn.t returned any results/i.test(j.error))throw Error("api");
 return j;
}
export function store(x){
 let u;
 try{u=new URL(x?.link)}catch{return}
 if(u.protocol!=="https:"||u.username||u.password||u.port)return;
 if(/(^|\.)google\.[a-z.]+$/i.test(u.hostname)||u.href.length>1500)return; // אסור להפנות לדפי גוגל
 const name=txt(x.name,40);
 if(!name)return;
 u.hash="";
 for(const k of [...u.searchParams.keys()])if(/^(utm_|gclid$|srsltid$|_x_)/i.test(k))u.searchParams.delete(k);
 const raw=v=>typeof v==="string"&&/\d/.test(v)&&v.length<30?txt(v,30):"";
 const priceN=num(x.extracted_price),totalN=num(x.extracted_total);
 const shipText=txt(x.shipping,30);
 const free=/חינם|free/i.test(shipText)||num(x.shipping_extracted)===0;
 const shipN=free?0:num(x.shipping_extracted);
 const ils=/₪|ILS/i.test(String(x.price||"")+String(x.total||""));
 return {name,url:u.href,ils,priceN,shipN,totalN,free,price:raw(x.price),total:raw(x.total),
  shipping:shipText,rating:num(x.rating),reviews:num(x.reviews),sort:totalN??priceN??Infinity};
}
const RLM="\u200F";
const ils=n=>n.toLocaleString("en-US",{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2})+" ₪";
// סכום להצגה: מספר מעוצב כשהמטבע שקל, אחרת הטקסט המקורי מהמקור. לא ממציאים ערכים.
const amount=(s,n,rawText)=>s.ils&&n!==undefined?ils(n):rawText;
const MEDALS=["🥇","🥈","🥉","▫️","▫️"];
export function card(p){
 const stores=p.stores.slice(0,5);
 const lines=[RLM+"🛍 "+txt(p.title,120)];
 if(p.rating)lines.push(RLM+"⭐ "+p.rating+(p.reviews?" · "+p.reviews.toLocaleString("en-US")+" ביקורות":"")+" · דירוג המוצר (כל המוכרים)");
 const buttons=[];
 stores.forEach((s,i)=>{
  const price=amount(s,s.priceN,s.price),total=amount(s,s.totalN,s.total);
  const ship=s.free?"משלוח חינם":s.shipN!==undefined&&s.ils?"משלוח "+ils(s.shipN):s.shipping?"משלוח: "+s.shipping:"משלוח: לא צוין";
  const main=total||price;
  lines.push("",RLM+MEDALS[i]+" "+s.name);
  if(s.rating)lines.push(RLM+"דירוג החנות: ⭐ "+s.rating+(s.reviews?" ("+s.reviews.toLocaleString("en-US")+")":""));
  if(!main)lines.push(RLM+"מחיר: לבדיקה בחנות");
  else if(total&&price&&total!==price)lines.push(RLM+"סה״כ "+total,RLM+"מחיר "+price+" + "+ship);
  else lines.push(RLM+(total?"סה״כ ":"מחיר ")+main+" · "+ship);
  buttons.push([{text:(MEDALS[i]+" "+s.name+(main?" · "+main:"")).slice(0,60),url:s.url}]);
 });
 lines.push("",RLM+"ℹ️ מחירים מגוגל Shopping · יש לאמת בחנות");
 return {text:lines.join("\n").slice(0,1000),photo:p.photo,reply_markup:{inline_keyboard:buttons}};
}
export async function compare(q,key,max=2){
 const j=await serp({engine:"google_shopping",q,gl:"il",hl:"he"},key);
 const seen=new Set(),picks=[];
 for(const x of j.shopping_results||[]){
  const id=x.product_id||x.title;
  if(!x.immersive_product_page_token||typeof x.title!=="string"||seen.has(id))continue;
  seen.add(id);picks.push(x);
  if(picks.length>=max)break;
 }
 const details=await Promise.allSettled(picks.map(x=>
  serp({engine:"google_immersive_product",page_token:x.immersive_product_page_token,more_stores:"1"},key)));
 const out=[],errors=[];
 details.forEach((d,i)=>{
  if(d.status==="rejected"){errors.push(d.reason.message);return}
  const stores=(d.value.product_results?.stores||[]).map(store).filter(Boolean).sort((a,b)=>a.sort-b.sort);
  if(!stores.length)return;
  const x=picks[i],pr=d.value.product_results||{};
  const photo=[x.thumbnail,pr.thumbnails?.[0]].find(v=>/^https:\/\//.test(v||""));
  out.push({title:txt(pr.title||x.title,120),rating:num(pr.rating)??num(x.rating),reviews:num(pr.reviews)??num(x.reviews),stores,photo});
 });
 return {products:out,errors};
}
export const VERSION="3.2.1";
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
   const global=cmd==="/global";
   const query=global?q.slice(7).trim():q;
   if(!query||(cmd&&!global)||query.length>100)
    return say("Findly "+VERSION+" · שלח שם מוצר או דגם עד 100 תווים.\nהשוואת מחירים בין חנויות היא ברירת המחדל. /global שם – חיפוש ישיר ב־Temu, AliExpress וחנויות בישראל.");
   if(!e.SERPAPI_KEY)return say("חסר SERPAPI_KEY ב־Cloudflare. שלח /status לאבחון.");
   if(!global){
    let c;
    try{c=await compare(query,e.SERPAPI_KEY.trim(),Number(e.MAX_PRODUCTS)||2)}
    catch(x){
     const m=scrub(x.message,e);log("compare_failed",{error:m});
     return say(m==="401"?"בדוק את מפתח SerpApi":m==="429"?"בדוק את מכסת SerpApi או נסה מאוחר יותר":"ההשוואה נכשלה. נסה שוב או שלח /status.");
    }
    if(c.errors.length)log("compare_errors",{errors:c.errors.map(x=>scrub(x,e))});
    if(c.products.length){
     for(const p of c.products){
      const k=card(p);
      let sent=false;
      if(k.photo){
       try{await send("sendPhoto",{photo:k.photo,caption:k.text,reply_markup:k.reply_markup});sent=true}
       catch(x){log("photo_failed",{error:scrub(x.message,e)})}
      }
      if(!sent)await send("sendMessage",{text:k.text,reply_markup:k.reply_markup});
      if(p!==c.products.at(-1))await new Promise(done=>setTimeout(done,1050));
     }
     return;
    }
    log("compare_empty",{});
    await say("לא נמצאה השוואת מחירים. מנסה חיפוש ישיר בחנויות...");
   }
   const result=await Promise.allSettled(groups.map(g=>search(query,g,e.SERPAPI_KEY.trim())));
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
