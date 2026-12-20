import test from 'node:test'
import assert from 'node:assert/strict'
import worker from './worker.js'
const env={OWNER_ID:'9',WEBHOOK_SECRET:'mock',SERPAPI_KEY:'mock',BOT_TOKEN:'mock'}
async function chat(t,id=9,secret='mock',text='נעלי ריצה'){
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
test('English search',async t=>assert.equal((await chat(t,9,'mock','running shoes')).rows.length,3))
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
