import { test } from 'node:test';
import assert from 'node:assert/strict';
import { managementFixture } from './helpers/management-fixture.mjs';
import { managementRate } from '../src/management-service.mjs';

const selection=[{id:'123',qty:3}];
test('collection buttons use every published Shopify collection, excluding Catálogo across pages',async()=>{
 const f=managementFixture();try{
  const graphql=f.api.graphql;
  f.api.graphql=async(query,variables)=>{
   if(query.includes('ManagementCollections')){
    f.calls.push({query,variables});
    return {collections:variables.after?{nodes:[{id:'gid://shopify/Collection/40',title:'Botellas',handle:'botellas',publishedOnPublication:true},{id:'gid://shopify/Collection/50',title:'Interna',handle:'interna',publishedOnPublication:false},{id:'gid://shopify/Collection/60',title:'CATALOGO',handle:'todo',publishedOnPublication:true}],pageInfo:{hasNextPage:false}}:{nodes:structuredClone(f.collections),pageInfo:{hasNextPage:true,endCursor:'collections-page-2'}}};
   }
   return graphql(query,variables);
  };
  const response=await f.call('/collections');assert.equal(response.status,200);
  assert.deepEqual((await response.json()).collections.map(c=>c.title),['Termos','Vasos','Botellas']);
  assert.equal(f.calls.filter(c=>c.query.includes('ManagementCollections')).length,2);
  assert.equal(f.calls.at(-1).variables.after,'collections-page-2');
  assert.equal((await f.call('/collections',null,{customer:''})).status,401);
 }finally{f.close();}
});
test('collection searches combine the native filter with text and preserve pagination and product visibility',async()=>{
 const f=managementFixture();try{
  await f.call('/catalog?q=TER-NEG&collection=10&after=next-page');
  const request=f.calls.find(c=>c.query.includes('ManagementCatalog'));
  assert.equal(request.variables.query,'collection:10 AND (TER-NEG)');assert.equal(request.variables.after,'next-page');
  assert.equal((await f.call('/catalog?collection=10%20OR%20status:draft')).status,422);
  f.variants[0].product.publishedOnPublication=false;
  assert.deepEqual((await(await f.call('/catalog?collection=10')).json()).products,[]);
  assert.deepEqual((await(await f.call('/catalog?ids=123')).json()).products,[],'hidden products stay hidden when restoring a selection');
  assert.equal((await f.call('/catalog?ids=invalid')).status,422);
 }finally{f.close();}
});

test('customer dashboard counts every operation by its actual status and excludes other owners beyond the first page',async()=>{
 const f=managementFixture();try{
  const {record}=await create(f),base=JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations WHERE id=?').get(record.id).document);
  const insert=f.sqlite.prepare('INSERT INTO management_operations(id,customer,version,created,updated,document) VALUES(?,?,?,?,?,?)');
  const now=new Date().toISOString();
  for(let i=0;i<55;i++){
   const r={...structuredClone(base),id:crypto.randomUUID()};
   insert.run(r.id,'42',1,now,now,JSON.stringify(r));
  }
  for(const commercial of ['agreed','cancelled','closed','active','expired']){
   const r={...structuredClone(base),id:crypto.randomUUID(),commercial:['active','expired'].includes(commercial)?'open':commercial};
   if(['agreed','active','expired'].includes(commercial))r.snapshot={usd:3600,ars:5400000,rate:1500,issued:now,due:new Date(Date.now()+(commercial==='expired'?-10000:86400000)).toISOString(),terms:'HOURS_24',lines:r.lines};
   insert.run(r.id,'42',1,now,now,JSON.stringify(r));
  }
  const other={...structuredClone(base),id:crypto.randomUUID(),customer:'99'};insert.run(other.id,'99',1,now,now,JSON.stringify(other));
  const response=await f.call('/state');assert.equal(response.status,200);const state=await response.json();
  assert.equal(state.records.length,50);assert.ok(state.nextCursor);assert.ok(Number.isFinite(Date.parse(state.serverTime)));
  assert.deepEqual(state.statusCounts,{'Por revisar':56,Vigente:2,Vencida:1,Cancelada:1,Finalizada:1});
  assert.ok(state.records.every(r=>r.id!==other.id));
  const filtered=await(await f.call('/state?estado=Vigente')).json();assert.equal(filtered.records.length,2);assert.equal(filtered.records[0].status,'Vigente');assert.deepEqual(filtered.statusCounts,state.statusCounts);
  assert.equal((await f.call('/state?estado=Incorrecto')).status,422);
 }finally{f.close();}
});
async function create(f,{qty=3}={}){
  const state=await(await f.call('/state')).json();
  const estimate=await(await f.call('/estimate',{lines:[{id:'123',qty}],csrf:state.csrf})).json();
  const payload={requestId:crypto.randomUUID(),lines:[{id:'123',qty}],observed:estimate.observed,stockAccepted:true,method:'Transferencia en pesos',personalization:'No',message:'Solicitud real',csrf:state.csrf};
  const response=await f.call('/create',payload);assert.equal(response.status,201,JSON.stringify(await response.clone().json()));
  return {record:(await response.json()).record,payload,state};
}
async function command(f,r,action,extra={}){
  const payload={id:r.id,version:r.version,commandId:crypto.randomUUID(),action,...extra};
  const response=await f.call('/command',payload,{admin:true});return {response,payload,record:(await response.clone().json()).record};
}
test('external requests use native USD, ceil half-box thresholds, explicit stock acceptance and idempotent persistence without Shopify mutations',async()=>{
 const f=managementFixture();try{
  const state=await(await f.call('/state')).json();
  assert.equal((await f.call('/estimate',{lines:[{id:'123',qty:2}],csrf:state.csrf})).status,422);
  for(const [qty,unit]of [[3,1200],[17,1200],[18,1100],[34,1100],[35,1000],[40,1000]]){
   const quote=await(await f.call('/estimate',{lines:[{id:'123',qty}],csrf:state.csrf})).json();assert.equal(quote.quote.lines[0].unit,unit);
  }
  const estimate=await(await f.call('/estimate',{lines:selection,csrf:state.csrf})).json();
  const body={requestId:crypto.randomUUID(),lines:selection,observed:estimate.observed,method:'Transferencia en pesos',personalization:'No',csrf:state.csrf,customer:'99'};
  assert.equal((await(await f.call('/create',body)).json()).state,'stock');
  body.stockAccepted=true;
  const first=await(await f.call('/create',body)).json();
  assert.equal(first.record.id,body.requestId);assert.equal(first.record.lines[0].unit,1200);
  assert.equal(f.sqlite.prepare('SELECT customer FROM management_operations').get().customer,'42');
  assert.equal((await(await f.call('/create',body)).json()).duplicate,true);
  assert.equal((await(await f.call('/create',{...body,requestId:crypto.randomUUID()})).json()).record.id,first.record.id);
  assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM management_operations').get().n,1);
  assert.ok(f.calls.every(c=>!c.query.includes('mutation')));
 }finally{f.close();}
});
test('staff publishes a version, private notes stay private, acceptance preserves deadline and payments keep exact audit and concurrency boundaries',async()=>{
 const f=managementFixture();try{
  let {record:r,state}=await create(f);
  const adminState=await(await f.call('/state',null,{admin:true})).json();r=adminState.records[0];
  let result=await command(f,r,'note',{text:'Nota interna confidencial'});assert.equal(result.response.status,200);r=result.record;
  const published=await command(f,r,'publish',{terms:'HOURS_24'});assert.equal(published.response.status,200);r=published.record;
  assert.equal(Date.parse(r.snapshot.due)-Date.parse(r.snapshot.issued),86400000);
  assert.equal((await command(f,r,'publish',{terms:'HOURS_24'})).response.status,409);
  const view=await(await f.call('/record?id='+r.id)).json();assert.equal(view.record.notes,undefined);assert.doesNotMatch(JSON.stringify(view),/confidencial|Personal Shopify|inputHash|commands/);
  const accepted=await f.call('/command',{id:r.id,version:r.version,commandId:crypto.randomUUID(),action:'accept',csrf:state.csrf});assert.equal(accepted.status,200);
  assert.equal((await accepted.json()).record.snapshot.due,r.snapshot.due);
  const stale=await command(f,r,'stage',{stage:'En preparación'});assert.equal(stale.response.status,409);
  r=(await(await f.call('/record?id='+r.id,null,{admin:true})).json()).record;
  const pay=await command(f,r,'payment',{amount:'18000.00',currency:'ARS',method:'Transferencia en pesos',date:new Date().toISOString(),reference:'INTERNA-1',note:'Solo equipo'});
  assert.equal(pay.response.status,200);r=pay.record;assert.equal(r.payments[0].usd,1200);
  assert.equal((await f.call('/command',pay.payload,{admin:true})).status,200);assert.equal(f.sqlite.prepare('SELECT version FROM management_operations').get().version,r.version);
  assert.equal((await f.call('/command',{...pay.payload,amount:'1.00'},{admin:true})).status,409);
  assert.equal((await command(f,r,'payment',{amount:'999999.00',currency:'USD',method:'Efectivo en dólares',date:new Date().toISOString()})).response.status,200);
  const publicView=await(await f.call('/record?id='+r.id)).json();assert.doesNotMatch(JSON.stringify(publicView),/INTERNA-1|Solo equipo|commands|actor/);
  r=(await(await f.call('/record?id='+r.id,null,{admin:true})).json()).record;
  const stage=await command(f,r,'stage',{stage:'En preparación'});assert.equal(stage.response.status,200);
  assert.ok(f.calls.every(c=>!c.query.includes('mutation')));
 }finally{f.close();}
});
test('authentication, ownership, scoped staff permissions, CSRF and request validation protect every business endpoint',async()=>{
 const f=managementFixture();try{
  const {record:r,payload}=await create(f);
  assert.equal((await f.call('/record?id='+r.id,null,{customer:'99'})).status,404);
  assert.equal((await f.call('/state',null,{customer:''})).status,401);
  assert.equal((await f.call('/state',null,{admin:true,auth:false})).status,401);
  assert.equal((await f.call('/create',{...payload,csrf:'forged'})).status,403);
  assert.equal((await f.call('/command',{id:r.id,version:r.version,commandId:crypto.randomUUID(),action:'note',text:'forged',csrf:payload.csrf})).status,403);
  f.api.staffScopes.delete('write_draft_orders');assert.equal((await command(f,r,'note',{text:'no permission'})).response.status,403);
  f.api.staffScopes.delete('read_customers');
  assert.equal((await f.call('/state',null,{admin:true})).status,200,'write_customers includes read access');
  f.api.staffScopes.delete('write_customers');assert.equal((await f.call('/state',null,{admin:true})).status,403);
  const page=await f.worker.fetch(new Request('https://worker.example/admin'),f.env);assert.match(page.headers.get('content-security-policy'),/frame-ancestors https:\/\/test.myshopify.com https:\/\/admin.shopify.com/);assert.doesNotMatch(await page.text(),/cliente@example.com|local-management-test/);
  assert.equal((await f.worker.fetch(new Request('https://worker.example/proxy/account/management/state'),f.env)).status,401);
 }finally{f.close();}
});
test('rate age uses last success: warning during second hour, configured fallback after two hours and unavailable without fallback',async()=>{
 const f=managementFixture();try{
  const now=Date.now();const first=await managementRate(f.env,f.api,now);assert.equal(first.value,1500);f.failRate(true);
  const stale=await managementRate(f.env,f.api,now+3700000);assert.equal(stale.stale,true);assert.equal(stale.value,1500);
  const unavailable=await managementRate(f.env,f.api,now+7300000);assert.equal(unavailable.available,false);
  f.sqlite.prepare('UPDATE management_settings SET document=?').run(JSON.stringify({fallbackRate:1700,whatsapp:'',defaultTerms:'HOURS_24'}));
  assert.equal((await managementRate(f.env,f.api,now+7400000)).value,1700);
  f.failRate(false);f.setRate(1800);assert.equal((await managementRate(f.env,f.api,now+7500000)).source,'Bluelytics · Blue vendedor');
 }finally{f.close();}
});
test('changed prices require review; expired budgets requote to one linked operation and versions remain immutable',async()=>{
 const f=managementFixture();try{
  let {record:r,state}=await create(f);r=(await(await f.call('/record?id='+r.id,null,{admin:true})).json()).record;
  r=(await command(f,r,'publish',{terms:'HOURS_24'})).record;
  r=(await command(f,r,'revision')).record;assert.equal(r.snapshot,null);assert.equal(r.versions.length,1);
  r=(await command(f,r,'edit',{lines:[{id:'123',qty:6,price:'9.00'}]})).record;
  assert.equal(r.lines[0].unit,900);assert.equal(r.versions[0].lines[0].unit,1200);
  r=(await command(f,r,'publish',{terms:'HOURS_24'})).record;assert.equal(r.versions.length,2);
  r.snapshot.due=new Date(Date.now()-1000).toISOString();f.sqlite.prepare('UPDATE management_operations SET document=? WHERE id=?').run(JSON.stringify(r),r.id);
  const estimate=await(await f.call('/estimate',{source:r.id,lines:r.lines.map(l=>({id:l.id,qty:l.qty})),csrf:state.csrf})).json();
  f.variants[0].price='20.00';const payload={source:r.id,requestId:crypto.randomUUID(),observed:estimate.observed,stockAccepted:true,method:r.method,personalization:r.personalization,csrf:state.csrf};
  const changed=await(await f.call('/requote',payload)).json();assert.equal(changed.state,'changed');
  payload.observed=changed.observed;const next=await(await f.call('/requote',payload)).json();assert.equal(next.state,'created');assert.equal(next.record.source,r.id);assert.equal(next.record.lines[0].qty,6);assert.equal(next.record.lines[0].unit,2200);
  assert.equal((await(await f.call('/requote',{...payload,requestId:crypto.randomUUID()})).json()).record.id,next.record.id);
 }finally{f.close();}
});

test('existing Dawn prepare, review and submit registers externally, resumes aliases and never creates Shopify drafts or orders',async()=>{
 const f=managementFixture();try{
  const call=async(path,body)=>f.worker.fetch(new Request(new URL(f.signedURL('/management/'+path).href.replace('/account/management/','/drafts/')),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),f.env);
  // Sign again after changing the path: proxy HMAC covers query parameters.
  const requestId=crypto.randomUUID(),body={requestId,lines:[{id:'123',quantity:3}],contact:{paymentMethod:'Transferencia en pesos',personalization:'No',notes:'Desde el carrito'}};
  const prepared=await(await call('prepare',body)).json();assert.equal(prepared.state,'ready');assert.equal(prepared.summary.total,3600);assert.equal(prepared.summary.noStock,true);
  assert.equal((await call('submit',{requestId,token:'forged',stockAccepted:true})).status,403);
  const accepted=await(await call('submit',{requestId,token:prepared.token,stockAccepted:true})).json();assert.equal(accepted.state,'confirmed');assert.equal(accepted.kind,'external');
  assert.equal(accepted.artifactId,`comprabox:operation:${accepted.reference}`,'Dawn requires an artifact reference to finish confirmation');
  assert.equal((await(await call('status',{requestId})).json()).name,accepted.name);
  const id2=crypto.randomUUID(),p2=await(await call('prepare',{...body,requestId:id2})).json();
  assert.equal((await(await call('submit',{requestId:id2,token:p2.token,stockAccepted:true})).json()).name,accepted.name);
  const recovered=await(await call('status',{requestId:id2})).json();
  assert.equal(recovered.name,accepted.name);assert.equal(recovered.artifactId,accepted.artifactId);
  assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM management_operations').get().n,1);
  assert.ok(f.calls.every(c=>!c.query.includes('mutation')));
 }finally{f.close();}
});

test('staff can add and remove real variants while preserving versions and rejecting unknown products or duplicate lines',async()=>{
 const f=managementFixture();try{
  let {record:r}=await create(f);r=(await(await f.call('/record?id='+r.id,null,{admin:true})).json()).record;
  f.variants.push({...structuredClone(f.variants[0]),id:'gid://shopify/ProductVariant/124',title:'Plateado'});
  const edited=await command(f,r,'edit',{lines:[{id:'124',qty:5,price:'10.25'}]});assert.equal(edited.response.status,200);assert.equal(edited.record.lines.length,1);assert.equal(edited.record.lines[0].variant,'Plateado');
  assert.equal((await command(f,edited.record,'edit',{lines:[{id:'999',qty:3,price:'1.00'}]})).response.status,422);
  assert.equal((await command(f,edited.record,'edit',{lines:[{id:'124',qty:3,price:'1.00'},{id:'124',qty:3,price:'1.00'}]})).response.status,422);
 }finally{f.close();}
});
