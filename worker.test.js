import test from 'node:test'
import assert from 'node:assert/strict'
import worker from './worker.js'
const env={OWNER_ID:'9',WEBHOOK_SECRET:'mock',SERPAPI_KEY:'mock',BOT_TOKEN:'mock'}
async function chat(t,id=9,secret='mock',text='/global נעלי ריצה'){
 let task,rows=[],queries=0
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url.startsWith('https://serpapi.com/')){
   queries++
   const pics=url.includes('google_images')
   return Response.json({[pics?'images_results':'organic_results']:(pics?
    ['aliexpress.com/item/12.html']:['temu.com/a-g-44.html','temu.com/b-g-44.html','badtemu.com/a-g-33.html','google.com/search','ksp.co.il/web/item/123']
    ).map(h=>({title:'test',link:'https://'+h,thumbnail:'https://example.org/a.jpg'}))})
  }
  if(url.endsWith('/sendPhoto'))return new Response('',{status:400})
  const b=JSON.parse(opts.body);if(b.text!=='🔎 מחפש…')rows.push(b)
  return Response.json({ok:true})
 })
 const r=await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({message:{chat:{id,type:'private'},text}})}),env,{waitUntil(p){task=p}})
 await task
 return {status:r.status,rows,queries}
}
test('reject invalid webhook',async t=>assert.equal((await chat(t,9,'invalid')).status,403))
test('other users cannot spend quota',async t=>assert.equal((await chat(t,8)).queries,0))
test('owner identification',async t=>assert.match((await chat(t,9,'mock','/id')).rows[0].text,/9/))
test('store priority, deduplication, direct links and fallback',async t=>{
 const {rows,queries}=await chat(t)
 assert.equal(queries,4)
 assert.deepEqual(rows.map(x=>new URL(x.reply_markup.inline_keyboard[0][0].url).hostname),['temu.com','aliexpress.com','ksp.co.il'])
})

import {product} from './worker.js'
const item=(path,fields={})=>product({link:'https://'+path,title:'Shoes',...fields})
test('only direct product paths',()=>{
 for(const path of ['temu.com/search_result.html?goods_id=5','ksp.co.il/item/5bad','google.com/search?q=shirt','temu.com.evil.org/a-g-1.html','ivory.co.il/catalog.php'])
  assert.equal(item(path),undefined)
 assert.equal(item('temu.com/goods.html?goods_id=5&utm_source=abc').url,'https://temu.com/goods.html?goods_id=5')
 assert.equal(item('ivory.co.il/catalog.php?id=123').key,'ivory.co.il:123')
})
test('only explicit prices with currency',()=>{
 const path='aliexpress.com/item/123.html'
 for(const price of [undefined,100,'$1..2','USD','99'])assert.doesNotMatch(item(path,{price}).text,/מחיר בתוצאה/)
 assert.match(item(path,{price:'₪129.90'}).text,/₪129\.90/)
})
test('ignore malformed and unavailable products',()=>{
 for(const fields of [{title:5},{title:'https://google.com/search'},{in_stock:false},{unsafe:true}])
  assert.equal(item('temu.com/a-g-1.html',fields),undefined)
})
test('English search',async t=>assert.equal((await chat(t,9,'mock','/global running shoes')).rows.length,3))
test('invalid JSON',async()=>{
 const r=await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:'{'}),env)
 assert.equal(r.status,400)
})

import {status,VERSION} from './worker.js'
test('health is public and exposes no secrets',async()=>{
 const r=await worker.fetch(new Request('https://example.org/health'),env)
 const j=await r.json()
 assert.deepEqual(j,{ok:true,version:VERSION})
})
test('/status is owner only',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({ok:true,result:{}}))
 assert.equal((await chat(t,8,'mock','/status')).rows.length,0)
})
test('/status reports env, webhook and never leaks secrets',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async url=>{
  calls.push(url)
  if(url.includes('getMe'))return Response.json({ok:true,result:{username:'FindlyShop_bot'}})
  if(url.includes('getWebhookInfo'))return Response.json({ok:true,result:{url:'https://example.org/telegram',pending_update_count:2,last_error_message:'403 Forbidden',last_error_date:1}})
  return Response.json({total_searches_left:77})
 })
 const out=await status({BOT_TOKEN:'tok123',WEBHOOK_SECRET:'s',SERPAPI_KEY:'key456',OWNER_ID:'9'},'https://example.org')
 assert.match(out,/@FindlyShop_bot/);assert.match(out,/כתובת תקינה/);assert.match(out,/77/);assert.match(out,/403 Forbidden/)
 assert.doesNotMatch(out,/tok123|key456/)
 const missing=await status({},'https://example.org')
 assert.match(missing,/BOT_TOKEN ❌/)
})
test('telegram failure is reported to owner without leaking token',async t=>{
 const sent=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url.endsWith('/sendMessage')){
   sent.push(JSON.parse(opts.body))
   return sent.length===1?Response.json({ok:false,description:'bad token mock'},{status:401}):Response.json({ok:true})
  }
  return Response.json({})
 })
 let task
 await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:JSON.stringify({message:{chat:{id:9,type:'private'},text:'/start'}})}),env,{waitUntil(p){task=p}})
 await task
 assert.equal(sent.length,2)
 assert.match(sent[1].text,/401/)
 assert.doesNotMatch(JSON.stringify(sent),/mock\/sendMessage/)
})
test('rejection is logged with a reason, not silent',async t=>{
 const logs=[]
 t.mock.method(console,'log',x=>logs.push(x))
 await chat(t,9,'wrong')
 assert.ok(logs.some(l=>/secret header mismatch/.test(l)))
})

test('fetch never uses redirect "error" (unsupported on Workers without a flag)',async t=>{
 const modes=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  modes.push(opts?.redirect)
  if(url.startsWith('https://serpapi.com/'))return Response.json({organic_results:[]})
  return Response.json({ok:true,result:{}})
 })
 for(const text of ['/start','נעלי ריצה']){
  let task
  await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:JSON.stringify({message:{chat:{id:9,type:'private'},text}})}),env,{waitUntil(p){task=p}})
  await task
 }
 assert.ok(modes.length>=3,String(modes))
 assert.ok(modes.every(m=>m==='manual'),String(modes))
})
test('redirect responses are treated as failures, not followed',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response('',{status:302,headers:{location:'https://evil.example'}}))
 const out=await status({BOT_TOKEN:'t',SERPAPI_KEY:'k'},'https://example.org')
 assert.match(out,/טלגרם: ❌/)
})

import {store,card} from './worker.js'
const shopMock=(t,{stores,calls=[]}={})=>t.mock.method(globalThis,'fetch',async(url,opts)=>{
 if(url.startsWith('https://serpapi.com/')){
  const u=new URL(url);calls.push(u.searchParams.get('engine'))
  if(u.searchParams.get('engine')==='google_shopping')return Response.json({shopping_results:[
   {title:'Nike Air Max 90',product_id:'1',immersive_product_page_token:'tok1',thumbnail:'https://example.org/a.jpg'},
   {title:'Nike Air Max 90',product_id:'1',immersive_product_page_token:'dup'},
   {title:'Nike Air Max 270',product_id:'2',immersive_product_page_token:'tok2'},
   {title:'Nike Air Max 97',product_id:'3',immersive_product_page_token:'tok3'}]})
  return Response.json({product_results:{title:'Nike Air Max 90',rating:4.6,reviews:120,stores}})
 }
 return Response.json({ok:true,result:{}})
})
const stores=[
 {name:'חנות יקרה',link:'https://expensive.example/p/1?utm_source=x',price:'₪500',extracted_price:500,shipping:'חינם',total:'₪500',extracted_total:500},
 {name:'חנות זולה',link:'https://cheap.example/p/1',price:'₪300',extracted_price:300,shipping:'₪30',shipping_extracted:30,total:'₪330',extracted_total:330,rating:4.5,reviews:80},
 {name:'גוגל',link:'https://www.google.com/shopping/product/1',price:'₪100',extracted_price:100},
 {name:'לא בטוחה',link:'http://insecure.example/p',price:'₪90',extracted_price:90}]
test('store(): merchant https links only, no google pages, tracking removed',()=>{
 assert.equal(store(stores[2]),undefined)
 assert.equal(store(stores[3]),undefined)
 assert.equal(store(stores[0]).url,'https://expensive.example/p/1')
 assert.equal(store({name:'x',link:'https://user:pw@a.example/'}),undefined)
})
test('default search compares prices, cheapest total first, direct merchant buttons',async t=>{
 const calls=[]
 shopMock(t,{stores,calls})
 let task,rows=[]
 t.mock.method(globalThis,'fetch',(orig=>async(url,opts)=>{
  if(!url.startsWith('https://serpapi.com/')){const b=JSON.parse(opts.body);if(b.text!=='🔎 מחפש…')rows.push(b)}
  return orig(url,opts)
 })(globalThis.fetch))
 await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:JSON.stringify({message:{chat:{id:9,type:'private'},text:'nike air max'}})}),env,{waitUntil(p){task=p}})
 await task
 assert.deepEqual(calls,['google_shopping','google_immersive_product','google_immersive_product'])
 assert.equal(rows.length,2)
 const first=rows[0].caption||rows[0].text
 assert.ok(first.indexOf('חנות זולה')<first.indexOf('חנות יקרה'))
 assert.match(first,/דירוג המוצר \(כל המוכרים\)/);assert.match(first,/דירוג החנות: ⭐ 4\.5 \(80\)/);assert.match(first,/סה״כ כולל משלוח 330 ₪/);assert.match(first,/מחיר 300 ₪ \+ משלוח 30 ₪/);assert.match(first,/סה״כ 500 ₪ · משלוח חינם/)
 const urls=rows[0].reply_markup.inline_keyboard.map(r=>r[0].url)
 assert.deepEqual(urls,['https://cheap.example/p/1','https://expensive.example/p/1'])
 assert.ok(!/google\./.test(urls.join()))
})
test('missing data is never invented',()=>{
 const c=card({title:'T',stores:[store({name:'S',link:'https://s.example/p'})]})
 assert.match(c.text,/מחיר: לבדיקה בחנות/)
 assert.doesNotMatch(c.text,/⭐|\d/)
})
test('falls back to direct store search when no comparison found',async t=>{
 let task,rows=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url.startsWith('https://serpapi.com/')){
   const eng=new URL(url).searchParams.get('engine')
   if(eng==='google_shopping')return Response.json({})
   return Response.json({organic_results:eng==='google'?[{title:'t',link:'https://temu.com/a-g-44.html'}]:[]})
  }
  rows.push(JSON.parse(opts.body));return Response.json({ok:true})
 })
 await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:JSON.stringify({message:{chat:{id:9,type:'private'},text:'shoes'}})}),env,{waitUntil(p){task=p}})
 await task
 assert.ok(rows.some(r=>r.reply_markup?.inline_keyboard[0][0].url==='https://temu.com/goods.html?goods_id=44'||/temu\.com/.test(JSON.stringify(r))))
})

test('non-shekel prices are shown as given, unknown shipping is stated',()=>{
 const c=card({title:'T',stores:[store({name:'S',link:'https://s.example/p',price:'$20.00',extracted_price:20})]})
 assert.match(c.text,/מחיר \$20\.00 · משלוח: לא צוין/)
})

import {picker} from './worker.js'
const kv=()=>({m:new Map(),async get(k){const v=this.m.get(k);return v?JSON.parse(v):null},async put(k,v,o){assert.ok(o.expirationTtl>=60);this.m.set(k,v)}})
async function flow(t,envx,updates){
 const calls=[],sent=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(url.startsWith('https://serpapi.com/')){
   const eng=new URL(url).searchParams.get('engine');calls.push(eng)
   if(eng==='google_shopping')return Response.json({shopping_results:[
    {title:'Air Max 90',product_id:'1',immersive_product_page_token:'tok1',thumbnail:'https://example.org/1.jpg',price:'₪400',source:'A'},
    {title:'Air Max 270',product_id:'2',immersive_product_page_token:'tok2',thumbnail:'https://example.org/2.jpg',price:'₪300',source:'B'}]})
   return Response.json({product_results:{title:'Air Max 270',stores}})
  }
  sent.push({method:url.split('/').pop(),...JSON.parse(opts.body)})
  return Response.json({ok:true,result:{}})
 })
 for(const u of updates){
  let task
  await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:JSON.stringify(u)}),envx,{waitUntil(p){task=p}})
  await task
 }
 return {calls,sent}
}
const msg=(text,id=9)=>({message:{chat:{id,type:'private'},text}})
const click=(data,id=9)=>({callback_query:{id:'cb',from:{id},data,message:{chat:{id,type:'private'}}}})
test('with cache: instant ack, photo album and model picker for one API call',async t=>{
 const e={...env,CACHE:kv()}
 const {calls,sent}=await flow(t,e,[msg('nike air max')])
 assert.deepEqual(calls,['google_shopping'])
 assert.deepEqual(sent.map(x=>x.method),['sendMessage','sendMediaGroup','sendMessage'])
 assert.equal(sent[0].text,'🔎 מחפש…')
 const kb=sent[2].reply_markup.inline_keyboard
 assert.equal(kb.length,2)
 assert.match(kb[1][0].callback_data,/^p:[a-f0-9]{12}:1$/)
 assert.ok(new TextEncoder().encode(kb[1][0].callback_data).length<=64)
})
test('choosing a model costs one call; repeat choice and repeat search are free',async t=>{
 const e={...env,CACHE:kv()}
 const a=await flow(t,e,[msg('nike air max')])
 const data=a.sent.at(-1).reply_markup.inline_keyboard[1][0].callback_data
 const b=await flow(t,e,[click(data),click(data),msg('Nike  Air MAX')])
 assert.deepEqual(b.calls,['google_immersive_product'])
 const cards=b.sent.filter(x=>x.method==='sendPhoto')
 assert.equal(cards.length,2)
 assert.match(cards[0].caption,/חנות זולה/)
 assert.equal(b.sent.filter(x=>x.method==='answerCallbackQuery').length,2)
})
test('expired or forged choices and non-owner clicks spend nothing',async t=>{
 const e={...env,CACHE:kv()}
 const {calls,sent}=await flow(t,e,[click('p:aaaaaaaaaaaa:0'),click('p:../x:0'),click('p:aaaaaaaaaaaa:0',8)])
 assert.equal(calls.length,0)
 assert.equal(sent.filter(x=>x.method==='sendMessage'&&/פגה/.test(x.text)).length,2)
 assert.ok(!sent.some(x=>x.chat_id===8&&x.method==='sendMessage'))
})
test('/setup is owner only and re-registers webhook with callback updates',async t=>{
 const other=await flow(t,env,[msg('/setup',8)])
 assert.ok(!other.sent.some(x=>x.method==='setWebhook'))
 const {sent}=await flow(t,env,[msg('/setup')])
 const w=sent.find(x=>x.method==='setWebhook')
 assert.equal(w.url,'https://example.org/telegram')
 assert.deepEqual(w.allowed_updates,['message','callback_query'])
})
test('picker text lists each model with price and source',()=>{
 const p=picker([{title:'A',price:'₪10',source:'S'},{title:'B',price:'',source:''}],'abcdefabcdef')
 assert.match(p.text,/1️⃣ A/);assert.match(p.text,/החל מ־₪10 · S/);assert.match(p.text,/2️⃣ B/)
})

test('private marketplace listings are separated, unranked and flagged; costly shipping is flagged',()=>{
 const st=[
  store({name:'eBay - ahlanz',link:'https://www.ebay.com/itm/1',price:'₪112.11',extracted_price:112.11,shipping:'₪272.40',shipping_extracted:272.4,total:'₪384.51',extracted_total:384.51,details_and_offers:[{text:'Pre-owned'}]}),
  store({name:'Nike IL',link:'https://nike.example/p',price:'₪500',extracted_price:500,shipping:'חינם',total:'₪500',extracted_total:500})]
 const c=card({title:'Air Max',stores:st})
 assert.ok(c.text.indexOf('🥇 Nike IL')<c.text.indexOf('♻️ מוכרים פרטיים'))
 assert.match(c.text,/♻️ eBay - ahlanz · משומש/)
 assert.match(c.text,/מחיר 112\.11 ₪ \+ משלוח 272\.40 ₪/)
 assert.match(c.text,/המשלוח יקר ביחס למחיר/)
 const labels=c.reply_markup.inline_keyboard.map(r=>r[0].text)
 assert.equal(labels[0],'🥇 Nike IL · 500 ₪')
 assert.equal(labels[1],'♻️ eBay - ahlanz · 384.51 ₪ כולל משלוח')
})

import {pageOffer,applyOffer,verifyStores} from './worker.js'
const ld=o=>'<html><head><script type="application/ld+json">'+JSON.stringify(o)+'</script></head></html>'
test('pageOffer reads schema.org product price, graph and meta fallback',()=>{
 assert.deepEqual(pageOffer(ld({'@type':'Product',name:'Air Max 270',offers:{price:'1,299.00',priceCurrency:'ils'}})),{price:1299,currency:'ILS',name:'Air Max 270'})
 assert.equal(pageOffer(ld({'@graph':[{'@type':'WebPage'},{'@type':['Product'],name:'X',offers:[{'@type':'AggregateOffer',lowPrice:50,priceCurrency:'USD'}]}]})).price,50)
 assert.equal(pageOffer('<meta property="product:price:amount" content="89.90"><meta property="product:price:currency" content="ILS">').price,89.9)
 assert.equal(pageOffer('<meta content="12" property="og:price:amount">').price,12)
 assert.equal(pageOffer('<html>no data</html><script type="application/ld+json">{bad</script>'),undefined)
})
const mk=(extra={})=>store({name:'S',link:'https://s.example/p',price:'₪300',extracted_price:300,shipping:'₪30',shipping_extracted:30,total:'₪330',extracted_total:330,...extra})
test('applyOffer: confirms, corrects, or leaves unverified; never invents',()=>{
 assert.equal(applyOffer(mk(),{price:302,currency:'ILS',name:''},'Air Max 270').check,'ok')
 const u=applyOffer(mk(),{price:111,currency:'ILS',name:''},'Air Max 270')
 assert.deepEqual([u.check,u.priceN,u.totalN,u.googleN,u.sort],['updated',111,141,300,141])
 const o=applyOffer(mk(),{price:33.74,currency:'USD',name:''},'Air Max 270')
 assert.deepEqual([o.check,o.priceN,o.pagePrice],['other',300,'33.74 USD'])
 assert.equal(applyOffer(mk(),undefined,'Air Max 270').check,'none')
 const m=applyOffer(mk(),{price:300,currency:'ILS',name:'Nike Air Max 2090 Size 11.5'},'Nike Air Max 270')
 assert.ok(m.mismatch&&m.sort>1e9)
 assert.equal(applyOffer(mk(),{price:300,currency:'ILS',name:'Nike Air Max 270 React'},'Nike Air Max 270').mismatch,undefined)
})
test('verifyStores re-ranks by the real price and the card shows what was checked',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.includes('cheap'))return new Response(ld({'@type':'Product',name:'Air Max 270',offers:{price:700,priceCurrency:'ILS'}}),{headers:{'content-type':'text/html'}})
  if(url.includes('blocked'))return new Response('',{status:403})
  return new Response(ld({'@type':'Product',name:'Air Max 270',offers:{price:500,priceCurrency:'ILS'}}),{headers:{'content-type':'text/html; charset=utf-8'}})
 })
 const p={title:'Air Max 270',stores:[
  store({name:'Cheap',link:'https://cheap.example/p',price:'₪300',extracted_price:300,shipping:'חינם',total:'₪300',extracted_total:300}),
  store({name:'Fair',link:'https://fair.example/p',price:'₪500',extracted_price:500,shipping:'חינם',total:'₪500',extracted_total:500}),
  store({name:'Blocked',link:'https://blocked.example/p',price:'₪600',extracted_price:600,shipping:'חינם',total:'₪600',extracted_total:600})]}
 await verifyStores(p)
 assert.deepEqual(p.stores.map(s=>[s.name,s.check]),[['Fair','ok'],['Blocked','none'],['Cheap','updated']])
 const c=card(p)
 assert.match(c.text,/✅ המחיר אומת מול דף החנות/)
 assert.match(c.text,/🔄 עודכן לפי דף החנות \(בגוגל הופיע 300 ₪\)/)
 assert.match(c.text,/❔ המחיר לא אומת מול החנות/)
 assert.equal(c.reply_markup.inline_keyboard[0][0].text,'✅🥇 Fair · 500 ₪')
})
