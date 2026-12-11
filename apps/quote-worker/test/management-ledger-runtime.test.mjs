import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import * as miniflare from 'miniflare';

test('native Workers/D1 commits one multi-order receipt atomically and rejects stale account versions without partial writes',async()=>{
 const modules=readdirSync(new URL('../src/',import.meta.url),{recursive:true}).filter(n=>n.endsWith('.mjs')).map(n=>({type:'ESModule',path:n.replaceAll('\\','/'),contents:readFileSync(new URL('../src/'+n.replaceAll('\\','/'),import.meta.url),'utf8')}));
 const main={type:'ESModule',path:'ledger-test.mjs',contents:`import {handleLedger} from './management-ledger-service.mjs';export default {async fetch(request,env){try{return await handleLedger({request,env,identity:{admin:true},path:new URL(request.url).pathname,body:request.method==='POST'?await request.json():undefined,actor:'Fixture',rate:{value:1500,available:true,source:'Fixture'}});}catch(e){return Response.json({message:e.message},{status:e.status||500});}}};`};
 const options={modules:[main,...modules],compatibilityDate:'2026-11-24',d1Databases:['DB']};
 const runtime=new miniflare.Miniflare(miniflare.convertV4MiniflareOptions?miniflare.convertV4MiniflareOptions(options):options);
 try{
  const db=await runtime.getD1Database('DB');
  for(const file of ['0006_management.sql','0007_customer_accounts.sql'])for(const sql of readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8').split(';').filter(s=>s.trim()))await db.prepare(sql).run();
  const ids=[crypto.randomUUID(),crypto.randomUUID()];
  for(const id of ids){const r={id,customer:'42',snapshot:{usd:10000},commercial:'closed',stage:'Entregado',created:new Date().toISOString(),lines:[],payments:[],history:[],commands:[]};await db.prepare('INSERT INTO management_operations(id,customer,document,created,updated) VALUES(?,?,?,?,?)').bind(id,'42',JSON.stringify(r),Date.now(),Date.now()).run();}
  const payload={commandId:crypto.randomUUID(),customer:'42',accountVersion:0,amount:'100.01',currency:'USD',method:'Efectivo en dólares',date:new Date().toISOString()};
  const send=body=>runtime.dispatchFetch('https://worker.example/account-payment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let response=await send(payload);assert.equal(response.status,200);const data=await response.json();assert.deepEqual(data.receipt.allocations.map(a=>a.usd),[5001,5000]);
  assert.equal((await send(payload)).status,200);assert.equal((await send({...payload,commandId:crypto.randomUUID()})).status,409);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM management_receipts').first()).n,1);
  assert.equal((await db.prepare('SELECT version FROM management_accounts WHERE customer=?').bind('42').first()).version,1);
  for(const row of (await db.prepare('SELECT document,version FROM management_operations').all()).results){assert.equal(row.version,2);assert.equal(JSON.parse(row.document).payments.length,1);}
 }finally{await runtime.dispose();}
});
