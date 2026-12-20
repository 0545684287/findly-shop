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
  rows.push(JSON.parse(opts.body))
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
  if(!url.startsWith('https://serpapi.com/'))rows.push(JSON.parse(opts.body))
  return orig(url,opts)
 })(globalThis.fetch))
 await worker.fetch(new Request('https://example.org/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'mock'},body:JSON.stringify({message:{chat:{id:9,type:'private'},text:'nike air max'}})}),env,{waitUntil(p){task=p}})
 await task
 assert.deepEqual(calls,['google_shopping','google_immersive_product','google_immersive_product'])
 assert.equal(rows.length,2)
 const first=rows[0].caption||rows[0].text
 assert.ok(first.indexOf('חנות זולה')<first.indexOf('חנות יקרה'))
 assert.match(first,/דירוג המוצר \(כל המוכרים\)/);assert.match(first,/דירוג החנות: ⭐ 4\.5 \(80\)/);assert.match(first,/סה״כ 330 ₪/);assert.match(first,/מחיר 300 ₪ \+ משלוח 30 ₪/);assert.match(first,/סה״כ 500 ₪ · משלוח חינם/)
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
