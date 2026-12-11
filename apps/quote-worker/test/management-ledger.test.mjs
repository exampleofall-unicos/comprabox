import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managementFixture} from './helpers/management-fixture.mjs';
import {newOperation} from '../src/management-domain.mjs';

function order(f,{usd=10000,paid=0,delivered=false,expired=false,customer='42',rate=1500}={}){
  const now=Date.now(),created=now-3*86400000,r=newOperation({id:crypto.randomUUID(),customer,contact:{name:'Prueba'},quote:{lines:[{id:'123',title:'Producto de prueba',qty:1,unit:usd}],rate},method:'Transferencia en pesos',personalization:'No'},'fixture',created);
  r.snapshot={productsUsd:usd,usd,ars:usd*rate,rate,issued:new Date(now-2*86400000).toISOString(),due:new Date(now+(expired?-86400000:86400000)).toISOString(),terms:'HOURS_24',lines:r.lines,version:1};r.versions=[structuredClone(r.snapshot)];r.commercial='agreed';
  if(paid)r.payments.push({id:crypto.randomUUID(),amount:paid,currency:'USD',usd:paid,date:new Date(created+1000).toISOString(),method:'Efectivo en dólares',actor:'INTERNAL_ACTOR',reference:'PRIVATE_REF',note:'PRIVATE_NOTE'});
  if(delivered){r.stage='Entregado';r.commercial='closed';r.deliveredAt=new Date(now-1000).toISOString();}
  f.sqlite.prepare('INSERT INTO management_operations(id,customer,document,created,updated) VALUES(?,?,?,?,?)').run(r.id,customer,JSON.stringify(r),created,now);
  return {...r,version:1,number:f.sqlite.prepare('SELECT number FROM management_operations WHERE id=?').get(r.id).number};
}
const read=async(f,id)=>(await(await f.call('/record?id='+id,null,{admin:true})).json()).record;
const account=async(f,customer='42')=>(await(await f.call('/account?customer='+customer,null,{admin:true})).json()).account;
async function payment(f,body={}){
  const payload={commandId:crypto.randomUUID(),customer:'42',amount:'90.00',currency:'USD',method:'Efectivo en dólares',date:new Date().toISOString(),...body};
  const response=await f.call('/account-payment',payload,{admin:true});return {response,data:await response.json(),payload};
}

test('account excludes unpaid undelivered quotes, includes partial and delivered orders beyond pagination, and never leaks another customer or private payment data',async()=>{
  const f=managementFixture();try{
    order(f);order(f,{paid:5000});order(f,{delivered:true});order(f,{customer:'99',paid:9900});
    for(let i=0;i<55;i++)order(f,{usd:100,delivered:true});
    const a=await account(f);assert.equal(a.orders.length,57);assert.equal(a.debt,20500);assert.equal(a.paymentsUsd,5000);
    const response=await f.call('/account'),view=await response.json();assert.equal(response.status,200);
    assert.doesNotMatch(JSON.stringify(view),/PRIVATE_|INTERNAL_ACTOR|"actor"|"note"|"reference"/);
    assert.equal((await f.call('/account?customer=99')).status,200);assert.equal((await(await f.call('/account?customer=99')).json()).account.debt,20500);
  }finally{f.close();}
});

test('one general receipt splits equally, redistributes capped balances, preserves exact cents, keeps excess credit and is idempotent',async()=>{
  const f=managementFixture();try{
    const a=order(f,{usd:3000,delivered:true}),b=order(f,{usd:10000,delivered:true}),c=order(f,{usd:10000,delivered:true});
    const p=await payment(f,{amount:'100.01'});assert.equal(p.response.status,200);
    assert.deepEqual(p.data.receipt.allocations.map(x=>x.usd),[3000,3501,3500]);
    assert.equal((await read(f,a.id)).commercial,'closed');assert.equal((await read(f,b.id)).payments[0].usd,3501);
    assert.equal((await f.call('/account-payment',p.payload,{admin:true})).status,200);
    assert.equal((await f.call('/account-payment',{...p.payload,amount:'1.00'},{admin:true})).status,409);
    assert.equal((await account(f)).paymentsCount,1);
    const q=await payment(f,{amount:'200.00'});assert.equal(q.response.status,200);
    assert.equal(q.data.account.debt,0);assert.equal(q.data.account.credit,7001);assert.equal(q.data.account.net,-7001);
    assert.equal((await read(f,c.id)).payments.reduce((n,p)=>n+p.usd,0),10000);
  }finally{f.close();}
});

test('partial order payments retain original rate within validity, require explicit attestation for late recording, and expired account payments use current FX',async()=>{
  const f=managementFixture();try{
    const a=order(f),date=new Date().toISOString();
    let response=await f.call('/command',{id:a.id,version:1,commandId:crypto.randomUUID(),action:'payment',amount:'75000.00',currency:'ARS',method:'Transferencia en pesos',date},{admin:true});
    assert.equal(response.status,200);let r=(await response.json()).record;assert.equal(r.payments[0].usd,5000);
    const doc=JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations WHERE id=?').get(a.id).document);doc.snapshot.due=new Date(Date.now()-1000).toISOString();
    f.sqlite.prepare('UPDATE management_operations SET document=? WHERE id=?').run(JSON.stringify(doc),a.id);
    const failed=await f.call('/command',{id:a.id,version:r.version,commandId:crypto.randomUUID(),action:'payment',amount:'1.00',currency:'USD',method:'Efectivo en dólares',date:new Date().toISOString()},{admin:true});assert.equal(failed.status,409);
    f.setRate(1600);f.sqlite.prepare('UPDATE management_rate SET attempted=0').run();
    const p=await payment(f,{amount:'80000.00',currency:'ARS',method:'Transferencia en pesos'});assert.equal(p.response.status,200);assert.equal(p.data.receipt.usd,5000);assert.equal(p.data.account.debt,0);
    assert.equal((await read(f,a.id)).payments[0].usd,5000);
    const b=order(f,{expired:true}),late={id:b.id,version:1,commandId:crypto.randomUUID(),action:'payment',amount:'75000.00',currency:'ARS',method:'Transferencia en pesos',date:new Date(Date.now()-36*3600000).toISOString(),inValidity:true,reason:'Transferencia verificada dentro del plazo'};
    response=await f.call('/command',late,{admin:true});assert.equal(response.status,200);assert.equal((await response.json()).record.payments[0].usd,5000);
    response=await f.call('/command',{...late,commandId:crypto.randomUUID(),version:2,date:new Date().toISOString()},{admin:true});assert.equal(response.status,422);
  }finally{f.close();}
});

test('delivery requires explicit debt authorization and finalizes the order while retaining its payable balance',async()=>{
  const f=managementFixture();try{
    const a=order(f),payload={id:a.id,version:1,commandId:crypto.randomUUID(),action:'stage',stage:'Entregado'};
    assert.equal((await f.call('/command',payload,{admin:true})).status,422);
    assert.equal((await f.call('/command',{...payload,allowDebt:true},{admin:true})).status,200);
    assert.equal((await read(f,a.id)).commercial,'closed');assert.equal((await account(f)).debt,10000);
    const p=await payment(f,{amount:'100.00'});assert.equal(p.response.status,200);assert.equal(p.data.account.debt,0);
    assert.equal((await read(f,a.id)).commercial,'closed');
  }finally{f.close();}
});

test('customer reports and private attachments do not credit money until staff approves once; ownership, CSRF and write scopes protect mutations',async()=>{
  const f=managementFixture();try{
    order(f,{delivered:true});const state=await(await f.call('/state')).json();
    const payload={commandId:crypto.randomUUID(),amount:'75000.00',currency:'ARS',method:'Transferencia en pesos',date:new Date().toISOString(),csrf:state.csrf,file:{name:'prueba.pdf',data:Buffer.from('%PDF-1.4\nfixture').toString('base64')}};
    assert.equal((await f.call('/payment-report',{...payload,csrf:'invalid'})).status,403);
    let response=await f.call('/payment-report',payload);assert.equal(response.status,201);const report=(await response.json()).report;
    assert.equal((await account(f)).debt,10000);assert.equal((await account(f)).paymentsCount,0);
    assert.equal((await f.call('/payment-file?id='+report.id,null,{customer:'99'})).status,404);
    assert.equal((await f.call('/payment-file?id='+report.id)).status,200);
    assert.equal((await f.call('/payment-report',payload)).status,200);
    const approve={commandId:crypto.randomUUID(),customer:'42',report:report.id,reportVersion:1};
    assert.equal((await f.call('/account-payment',{...approve,csrf:state.csrf})).status,403);
    f.api.staffScopes.delete('write_draft_orders');assert.equal((await f.call('/account-payment',approve,{admin:true})).status,403);f.api.staffScopes.add('write_draft_orders');
    response=await f.call('/account-payment',approve,{admin:true});assert.equal(response.status,200);assert.equal((await response.json()).receipt.usd,5000);
    assert.equal((await f.call('/account-payment',approve,{admin:true})).status,200);
    assert.equal((await f.call('/account-payment',{...approve,commandId:crypto.randomUUID()},{admin:true})).status,409);
    assert.equal((await account(f)).paymentsCount,1);
    const other=await f.call('/payment-report',{...payload,commandId:crypto.randomUUID(),file:{name:'script.html',data:Buffer.from('<script>bad</script>').toString('base64')}});assert.equal(other.status,422);
  }finally{f.close();}
});

test('credit application records no second receipt and reversal restores every affected order with immutable original payments',async()=>{
  const f=managementFixture();try{
    const first=await payment(f,{amount:'100.00'});assert.equal(first.response.status,200);assert.equal(first.data.account.credit,10000);
    const r=order(f,{usd:6000,delivered:true});
    let response=await f.call('/apply-credit',{commandId:crypto.randomUUID(),customer:'42',orders:[r.id]},{admin:true});assert.equal(response.status,200);
    assert.equal((await account(f)).credit,4000);assert.equal((await account(f)).paymentsCount,1);
    const reverse={commandId:crypto.randomUUID(),customer:'42',receipt:first.data.receipt.id,reason:'Corrección de carga'};
    response=await f.call('/reverse-payment',reverse,{admin:true});assert.equal(response.status,200);
    const a=await account(f);assert.equal(a.credit,0);assert.equal(a.debt,6000);assert.equal(a.paymentsCount,0);
    assert.ok((await read(f,r.id)).payments[0].reversedAt);assert.equal((await read(f,r.id)).payments[0].usd,6000);
    assert.equal((await f.call('/reverse-payment',reverse,{admin:true})).status,200);
  }finally{f.close();}
});

test('concurrent account mutations never overpay orders or persist partial receipts and stale multi-order CAS rolls the whole batch back',async()=>{
  const f=managementFixture();try{
    const a=order(f,{usd:10000,delivered:true}),b=order(f,{usd:10000,delivered:true});
    const results=await Promise.all([payment(f,{amount:'150.00',accountVersion:0}),payment(f,{amount:'150.00',accountVersion:0})]);
    assert.deepEqual(results.map(p=>p.response.status).sort(),[200,409]);
    assert.equal((await account(f)).debt,5000);assert.equal((await account(f)).paymentsCount,1);
    assert.equal((await read(f,a.id)).payments[0].usd,7500);assert.equal((await read(f,b.id)).payments[0].usd,7500);
  }finally{f.close();}
});

test('shipping stays in ARS outside product debt, discounts adjust products and shipping-paid checkbox remains available after delivery',async()=>{
  const f=managementFixture();try{
    let r=order(f,{delivered:true});
    const cmd=async(action,extra)=>{const response=await f.call('/command',{id:r.id,version:r.version,commandId:crypto.randomUUID(),action,...extra},{admin:true});assert.equal(response.status,200);r=(await response.json()).record;};
    await cmd('adjust',{kind:'shipping',amount:'10000.00',reason:'Envío acordado'});assert.equal((await account(f)).debt,10000);assert.equal(r.charges[0].currency,'ARS');
    await cmd('charge-paid',{charge:r.charges[0].id,paid:true});assert.equal(r.charges[0].paid,true);
    await cmd('adjust',{kind:'discount',amount:'10.00',reason:'Descuento aprobado'});assert.equal((await account(f)).debt,9000);
    const view=await(await f.call('/record?id='+r.id)).json();assert.doesNotMatch(JSON.stringify(view),/"actor"|Personal Shopify/);
  }finally{f.close();}
});

test('a changed order rolls back account version, every allocation and the receipt together',async()=>{
 const f=managementFixture();try{
  const a=order(f,{delivered:true}),b=order(f,{delivered:true}),original=f.DB.batch;
  let injected=false;f.DB.batch=async statements=>{if(!injected){injected=true;f.sqlite.prepare('UPDATE management_operations SET version=version+1 WHERE id=?').run(b.id);}return original.call(f.DB,statements);};
  const p=await payment(f,{amount:'50.00'});assert.equal(p.response.status,409);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM management_receipts').get().n,0);
  assert.equal((await account(f)).version,0);assert.equal((await read(f,a.id)).payments.length,0);assert.equal((await read(f,b.id)).payments.length,0);
 }finally{f.close();}
});

test('missing FX preserves an unverified report and blocks ARS credit; configured fallback and USDT use explicit recorded conversions',async()=>{
 const f=managementFixture();try{
  order(f,{delivered:true});f.failRate(true);
  const state=await(await f.call('/state')).json();
  const body={commandId:crypto.randomUUID(),amount:'15000.00',currency:'ARS',method:'Transferencia en pesos',date:new Date().toISOString(),csrf:state.csrf};
  const reported=await f.call('/payment-report',body);assert.equal(reported.status,201);const report=(await reported.json()).report;
  const approve={commandId:crypto.randomUUID(),customer:'42',report:report.id,reportVersion:1};
  assert.equal((await f.call('/account-payment',approve,{admin:true})).status,503);
  assert.equal((await account(f)).reports[0].status,'pending');assert.equal((await account(f)).paymentsCount,0);
  f.sqlite.prepare('UPDATE management_rate SET fetched=?,attempted=?').run(Date.now()-3*3600000,Date.now());
  f.sqlite.prepare('UPDATE management_settings SET document=?').run(JSON.stringify({fallbackRate:1500,defaultTerms:'HOURS_24',whatsapp:''}));
  const response=await f.call('/account-payment',approve,{admin:true});assert.equal(response.status,200);assert.match((await response.json()).receipt.rateSource,/Respaldo/);
  const p=await payment(f,{amount:'5.00',currency:'USDT',method:'Transferencia en USDT'});assert.equal(p.response.status,200);assert.equal(p.data.receipt.usd,500);assert.equal(p.data.receipt.rate,1);
 }finally{f.close();}
});

test('customer selects which debts to pay; credit-use requests require approval and create no second incoming payment',async()=>{
 const f=managementFixture();try{
  const a=order(f,{delivered:true}),b=order(f,{delivered:true});
  const p=await payment(f,{amount:'150.00',orders:[b.id]});assert.equal(p.response.status,200);assert.equal(p.data.account.credit,5000);assert.equal((await read(f,a.id)).payments.length,0);
  const state=await(await f.call('/state')).json(),payload={commandId:crypto.randomUUID(),credit:true,orders:[a.id],csrf:state.csrf};
  const reported=await f.call('/payment-report',payload);assert.equal(reported.status,201);const r=(await reported.json()).report;
  assert.equal((await account(f)).debt,10000);
  const approve=await f.call('/account-payment',{commandId:crypto.randomUUID(),customer:'42',report:r.id,reportVersion:r.version},{admin:true});assert.equal(approve.status,200);
  const view=await account(f);assert.equal(view.debt,5000);assert.equal(view.credit,0);assert.equal(view.paymentsCount,1);assert.equal(view.reports[0].status,'approved');
 }finally{f.close();}
});

test('account maintenance pauses financial writes while keeping customer statements readable',async()=>{
 const f=managementFixture();try{
  order(f,{delivered:true});f.env.ACCOUNT_WRITES_ENABLED='false';
  assert.equal((await payment(f)).response.status,503);
  assert.equal((await f.call('/account')).status,200);assert.equal((await account(f)).debt,10000);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM management_receipts').get().n,0);
 }finally{f.close();}
});

test('existing credit can explicitly fund a newly confirmed valid order without turning all unpaid quotes into account debt',async()=>{
 const f=managementFixture();try{
  await payment(f,{amount:'100.00'});const a=order(f),b=order(f);
  let view=await account(f);assert.equal(view.debt,0);assert.equal(view.creditOrders.length,2);
  const result=await f.call('/apply-credit',{commandId:crypto.randomUUID(),customer:'42',orders:[a.id]},{admin:true});assert.equal(result.status,200);
  view=await account(f);assert.equal(view.debt,0);assert.equal(view.credit,0);assert.equal(view.paymentsCount,1);
  assert.equal((await read(f,a.id)).payments[0].usd,10000);assert.equal((await read(f,b.id)).payments.length,0);
 }finally{f.close();}
});
