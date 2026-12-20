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
 // שוק של מוכרים פרטיים / יד שנייה: מודעה בודדת, לעיתים משומשת או במידה אחת, ולכן לא מדורגת מול חנויות
 const market=/(^|\.)(ebay|etsy|poshmark|mercari|grailed|vinted|depop|stockx|goat)\./i.test(u.hostname)||/^(ebay|etsy|poshmark|mercari|grailed|vinted|depop|stockx|goat)\b/i.test(name);
 const notes=[x.details_and_offers,x.tags].flat().map(v=>typeof v==="string"?v:v?.text).filter(v=>typeof v==="string").join(" ");
 const used=/used|pre-?owned|refurbished|משומש|יד שנייה|מחודש/i.test(notes);
 return {name,url:u.href,market,used,ils,priceN,shipN,totalN,free,price:raw(x.price),total:raw(x.total),
  shipping:shipText,rating:num(x.rating),reviews:num(x.reviews),sort:totalN??priceN??Infinity};
}
const RLM="\u200F";
const ils=n=>n.toLocaleString("en-US",{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2})+" ₪";
// סכום להצגה: מספר מעוצב כשהמטבע שקל, אחרת הטקסט המקורי מהמקור. לא ממציאים ערכים.
const amount=(s,n,rawText)=>s.ils&&n!==undefined?ils(n):rawText;
const MEDALS=["🥇","🥈","🥉","▫️","▫️"];
export function card(p){
 const retail=p.stores.filter(s=>!s.market).slice(0,5);
 const market=p.stores.filter(s=>s.market).slice(0,retail.length?2:4);
 const lines=[RLM+"🛍 "+txt(p.title,120)];
 if(p.rating)lines.push(RLM+"⭐ "+p.rating+(p.reviews?" · "+p.reviews.toLocaleString("en-US")+" ביקורות":"")+" · דירוג המוצר (כל המוכרים)");
 const buttons=[];
 const block=(s,icon)=>{
  const price=amount(s,s.priceN,s.price),total=amount(s,s.totalN,s.total);
  const ship=s.free?"משלוח חינם":s.shipN!==undefined&&s.ils?"משלוח "+ils(s.shipN):s.shipping?"משלוח: "+s.shipping:"משלוח: לא צוין";
  const main=total||price;
  lines.push("",RLM+icon+" "+s.name+(s.used?" · משומש":""));
  if(s.rating)lines.push(RLM+"דירוג החנות: ⭐ "+s.rating+(s.reviews?" ("+s.reviews.toLocaleString("en-US")+")":""));
  if(!main)lines.push(RLM+"מחיר: לבדיקה בחנות");
  else if(total&&price&&total!==price){
   lines.push(RLM+"סה״כ כולל משלוח "+total,RLM+"מחיר "+price+" + "+ship);
   if(s.priceN>0&&s.shipN>s.priceN*0.5)lines.push(RLM+"⚠️ המשלוח יקר ביחס למחיר");
  }
  else lines.push(RLM+(total?"סה״כ ":"מחיר ")+main+" · "+ship);
  const label=main?" · "+main+(total&&price&&total!==price?" כולל משלוח":""):"";
  buttons.push([{text:(icon+" "+s.name+label).slice(0,60),url:s.url}]);
 };
 retail.forEach((s,i)=>block(s,MEDALS[i]));
 if(market.length){
  lines.push("",RLM+"♻️ מוכרים פרטיים – מודעה בודדת, ייתכן משומש, מידה או צבע אחר:");
  market.forEach(s=>block(s,"♻️"));
 }
 lines.push("",RLM+"ℹ️ מחירים מגוגל Shopping · יש לאמת בחנות");
 return {text:lines.join("\n").slice(0,1000),photo:p.photo,reply_markup:{inline_keyboard:buttons}};
}
// שלב 1: מועמדים (קריאה אחת). שלב 2: חנויות למוצר שנבחר (קריאה אחת).
export async function candidates(q,key,max=4){
 const j=await serp({engine:"google_shopping",q,gl:"il",hl:"he"},key);
 const seen=new Set(),out=[];
 for(const x of j.shopping_results||[]){
  const id=txt(String(x.product_id||""),40)||txt(x.title,40);
  if(!x.immersive_product_page_token||typeof x.title!=="string"||!id||seen.has(id))continue;
  seen.add(id);
  out.push({id,title:txt(x.title,120),token:String(x.immersive_product_page_token),
   thumb:/^https:\/\//.test(x.thumbnail||"")&&x.thumbnail.length<1000?x.thumbnail:undefined,
   price:typeof x.price==="string"&&/\d/.test(x.price)?txt(x.price,25):"",source:txt(x.source,30),
   rating:num(x.rating),reviews:num(x.reviews)});
  if(out.length>=max)break;
 }
 return out;
}
export async function details(c,key){
 const d=await serp({engine:"google_immersive_product",page_token:c.token,more_stores:"1"},key);
 const pr=d.product_results||{};
 const stores=(pr.stores||[]).map(store).filter(Boolean).sort((a,b)=>a.sort-b.sort);
 const photo=[c.thumb,pr.thumbnails?.[0]].find(v=>/^https:\/\//.test(v||""));
 return {title:txt(pr.title||c.title,120),rating:num(pr.rating)??c.rating,reviews:num(pr.reviews)??c.reviews,stores,photo};
}
const NUMS=["1️⃣","2️⃣","3️⃣","4️⃣"];
export function picker(list,rid){
 const lines=[RLM+"🔎 מצאתי כמה דגמים. בחר את המתאים להשוואת מחירים:"];
 list.forEach((c,i)=>{
  lines.push("",RLM+NUMS[i]+" "+c.title);
  const info=[c.price&&"החל מ־"+c.price,c.source].filter(Boolean).join(" · ");
  if(info)lines.push(RLM+info);
 });
 return {text:lines.join("\n").slice(0,3500),
  reply_markup:{inline_keyboard:list.map((c,i)=>[{text:(NUMS[i]+" "+c.title).slice(0,48),callback_data:"p:"+rid+":"+i}])}};
}
// זיכרון מטמון (KV). אופציונלי: בלעדיו הבוט ממשיך לעבוד, רק בלי בחירת דגם ובלי חיסכון בקריאות.
async function kvGet(e,k){try{return e.CACHE?await e.CACHE.get(k,"json"):null}catch{return null}}
async function kvPut(e,k,v,ttl){try{if(e.CACHE)await e.CACHE.put(k,JSON.stringify(v),{expirationTtl:ttl})}catch{}}
const SERP_NOTE=m=>m==="401"?"בדוק את מפתח SerpApi":m==="429"?"בדוק את מכסת SerpApi או נסה מאוחר יותר":"";
export const VERSION="3.3.1";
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
   if(Array.isArray(w.allowed_updates)&&w.allowed_updates.length&&!w.allowed_updates.includes("callback_query"))
    lines.push("⚠️ כפתורי בחירה חסומים ב־Webhook. שלח /setup לתיקון.");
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
 lines.push("זיכרון מטמון: "+(e.CACHE?"✅ פעיל":"❌ לא מחובר (הבוט עובד, בלי בחירת דגם)"));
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
  let up;
  try{up=await req.json()}catch{log("invalid_json");return new Response("Invalid JSON",{status:400})}
  const cq=up?.callback_query,m=up?.message||cq?.message;
  if(m?.chat?.type!=="private"||!Number.isSafeInteger(m.chat.id)||(cq?cq.from?.id!==m.chat.id||typeof cq.data!=="string":typeof m.text!=="string")){
   log("update_ignored",{hasMessage:!!m,chatType:m?.chat?.type||null});
   return new Response("OK");
  }
  const id=m.chat.id,q=cq?"":(m.text||"").trim();
  const cmd=q.startsWith("/")?q.split(/[\s@]/)[0].toLowerCase():null;
  log("update",{cmd,len:q.length,callback:!!cq});
  const send=(method,body)=>tg(e,method,{chat_id:id,...body});
  const say=text=>send("sendMessage",{text});
  const isOwner=!!e.OWNER_ID&&String(id)===String(e.OWNER_ID).trim();
  const key=()=>String(e.SERPAPI_KEY).trim();
  async function sendCard(p){
   const k=card(p);
   if(k.photo){
    try{return await send("sendPhoto",{photo:k.photo,caption:k.text,reply_markup:k.reply_markup})}
    catch(x){log("photo_failed",{error:scrub(x.message,e)})}
   }
   return send("sendMessage",{text:k.text,reply_markup:k.reply_markup});
  }
  // חנויות למוצר אחד, עם מטמון של 3 שעות
  async function showProduct(c){
   let p=await kvGet(e,"d2:"+c.id);
   if(p)log("cache_hit",{kind:"details"});
   else{
    p=await details(c,key());
    if(p.stores.length)await kvPut(e,"d2:"+c.id,p,10800);
   }
   if(!p.stores.length)return say("לא נמצאו חנויות עם מחיר למוצר הזה. נסה דגם אחר.");
   return sendCard(p);
  }
  async function run(){
   if(cq){
    try{await tg(e,"answerCallbackQuery",{callback_query_id:cq.id,text:isOwner?"משווה מחירים…":""})}catch{}
    if(!isOwner)return;
    const mt=cq.data.match(/^p:([a-f0-9]{12}):([0-3])$/);
    const list=mt&&await kvGet(e,"c:"+mt[1]);
    const c=list?.[Number(mt[2])];
    if(!c)return say("הבחירה פגה. שלח את שם המוצר שוב.");
    if(!e.SERPAPI_KEY)return say("חסר SERPAPI_KEY ב־Cloudflare. שלח /status לאבחון.");
    try{return await showProduct(c)}
    catch(x){
     const er=scrub(x.message,e);log("details_failed",{error:er});
     return say(SERP_NOTE(er)||"ההשוואה נכשלה. נסה שוב או שלח /status.");
    }
   }
   if(cmd==="/id")return say("מזהה הצ׳אט שלך: "+id);
   if(!e.OWNER_ID)return say("מזהה הצ׳אט שלך: "+id+"\nלהפעלה יש להגדיר OWNER_ID ב־Cloudflare.");
   if(!isOwner){
    if(cmd==="/start")return say("Findly נמצא כרגע בשלב בדיקות פרטי.");
    return;
   }
   if(cmd==="/status")return say(await status(e,url.origin));
   if(cmd==="/setup"){
    await tg(e,"setWebhook",{url:url.origin+"/telegram",secret_token:e.WEBHOOK_SECRET,allowed_updates:["message","callback_query"]});
    return say("ה־Webhook הוגדר מחדש לכתובת השרת, כולל כפתורי בחירה. ✅");
   }
   if(cmd==="/start")return say("ברוך הבא ל־Findly 🛍\nשלח שם מוצר בעברית או באנגלית, בחר דגם, וקבל השוואת מחירים בין חנויות.\n/global שם – חיפוש ישיר ב־Temu, AliExpress וחנויות בישראל\n/status – אבחון המערכת\n/setup – הגדרת ה־Webhook מחדש\n/id – מזהה הצ׳אט שלך");
   const global=cmd==="/global";
   const query=global?q.slice(7).trim():q;
   if(!query||(cmd&&!global)||query.length>100)
    return say("Findly "+VERSION+" · שלח שם מוצר או דגם עד 100 תווים.\nהשוואת מחירים בין חנויות היא ברירת המחדל. /global שם – חיפוש ישיר ב־Temu, AliExpress וחנויות בישראל.");
   if(!e.SERPAPI_KEY)return say("חסר SERPAPI_KEY ב־Cloudflare. שלח /status לאבחון.");
   try{await say("🔎 מחפש…")}catch(x){log("ack_failed",{error:scrub(x.message,e)})}
   if(!global){
    const qk="q:"+query.toLowerCase().replace(/\s+/g," ");
    let list=await kvGet(e,qk);
    if(list)log("cache_hit",{kind:"search"});
    else{
     try{list=await candidates(query,key())}
     catch(x){
      const er=scrub(x.message,e);log("compare_failed",{error:er});
      return say(SERP_NOTE(er)||"ההשוואה נכשלה. נסה שוב או שלח /status.");
     }
     if(list.length)await kvPut(e,qk,list,21600);
    }
    if(list.length){
     try{
      if(e.CACHE&&list.length>1){
       const rid=crypto.randomUUID().replace(/-/g,"").slice(0,12);
       await kvPut(e,"c:"+rid,list,86400);
       const media=list.map((c,i)=>c.thumb&&{type:"photo",media:c.thumb,caption:NUMS[i]+" "+c.title.slice(0,80)}).filter(Boolean);
       if(media.length>1){
        try{await send("sendMediaGroup",{media})}catch(x){log("photo_failed",{error:scrub(x.message,e)})}
       }
       return await send("sendMessage",picker(list,rid));
      }
      // בלי מטמון אין כפתורי בחירה: מציגים ישירות את המובילים
      const top=list.slice(0,e.CACHE?1:Number(e.MAX_PRODUCTS)||2);
      for(const c of top){
       await showProduct(c);
       if(c!==top.at(-1))await new Promise(done=>setTimeout(done,1050));
      }
      return;
     }catch(x){
      const er=scrub(x.message,e);log("details_failed",{error:er});
      return say(SERP_NOTE(er)||"ההשוואה נכשלה. נסה שוב או שלח /status.");
     }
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
