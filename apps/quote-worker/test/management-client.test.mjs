import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
import {managementFixture} from './helpers/management-fixture.mjs';
const {JSDOM}=createRequire(new URL('../../quote-service/package.json',import.meta.url))('jsdom');
const waitFor=async check=>{for(let i=0;i<150;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Browser did not finish requested action');};
async function browser(f,{admin=false,initialSelection=null}={}){
 const url=admin?'https://worker.example/admin':'https://comprabox.com.ar/apps/comprabox-quotes/account';
 const response=await f.worker.fetch(new Request(admin?url:f.signedURL('')),f.env);
 const dom=new JSDOM(await response.text(),{url,runScripts:'outside-only'}),w=dom.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;
 w.structuredClone=structuredClone;
 if(initialSelection)w.localStorage.setItem('comprabox.management.selection:test.myshopify.com:'+ (admin?'staff':'42'),JSON.stringify(initialSelection));
 if(admin)w.shopify={idToken:async()=>'test-fixture-token'};
 w.fetch=async(url,options={})=>{
  const target=new URL(url,w.location),body=options.body?JSON.parse(options.body):undefined;
  if(target.pathname.endsWith('/account/profile'))return f.worker.fetch(new Request(f.signedURL('/profile'),{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env);
  const path=target.pathname.split('/management')[1]+target.search;
  return f.call(path,body,{admin});
 };
 const scriptResponse=await f.worker.fetch(new Request(admin?'https://worker.example/admin/client.js':f.signedURL('/management/client.js')),f.env);
 w.eval(await scriptResponse.text());await waitFor(()=>w.document.querySelector('h1')?.textContent.includes(admin?'El trabajo de hoy':'Dashboard'));
 return dom;
}
test('compiled client creates an external request, updates its profile and reveals no prototype data or internal notes',async()=>{
 const f=managementFixture();let dom;try{
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  assert.doesNotMatch(w.document.body.textContent,/Lucía|Almacén Norte|Prototipo|Datos de ejemplo/);
  w.location.hash='#/perfil';await waitFor(()=>$('[data-action="profile"]'));
  $('[data-action="profile"]').click();const form=$('[data-form="profile"]');form.querySelector('[name="firstName"]').value='Franco';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>!$('dialog').open&&f.native.firstName==='Franco');
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-selection="123"]'));
  const input=$('[data-selection="123"]');input.value='3';input.dispatchEvent(new w.Event('change',{bubbles:true}));
  $('[data-action="review"]').click();await waitFor(()=>$('[data-form="create"]'));
  assert.match($('dialog').textContent,/Se solicitaron productos agotados/);
  const createForm=$('[data-form="create"]');createForm.querySelector('[name="message"]').value='Mi mensaje privado';
  createForm.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await waitFor(()=>w.document.body.textContent.includes('recibida')&&f.sqlite.prepare('SELECT count(*) AS n FROM management_operations').get().n===1);
  assert.equal(JSON.parse(w.localStorage.getItem('comprabox.management.selection:test.myshopify.com:42'))['123'],undefined);
  for(let i=0;i<w.sessionStorage.length;i++)assert.doesNotMatch(w.sessionStorage.getItem(w.sessionStorage.key(i)),/Mi mensaje privado|cliente@example/);
  assert.ok(f.calls.filter(c=>c.query.includes('mutation')).every(c=>c.query.includes('SaveAccountProfile')));
 }finally{dom?.window.close();f.close();}
});
test('customer assembles three different products into one request from the compiled interface',async()=>{
 const f=managementFixture();let dom;try{
  for(const [id,productId,title]of [['124','2','Vaso'],['125','3','Botella']]){
   const item=structuredClone(f.variants[0]);item.id='gid://shopify/ProductVariant/'+id;item.product.id='gid://shopify/Product/'+productId;item.product.title=title;item.inventoryQuantity=10;f.variants.push(item);
  }
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-selection="125"]'));
  for(const [id,qty]of [['123',3],['124',6],['125',9]]){
   const input=$(`[data-selection="${id}"]`);input.value=String(qty);input.dispatchEvent(new w.Event('input',{bubbles:true}));
  }
  $('[data-action="review"]').click();await waitFor(()=>$('[data-form="create"]'));
  assert.match($('dialog').textContent,/Vaso/);assert.match($('dialog').textContent,/Botella/);
  $('[data-form="create"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await waitFor(()=>f.sqlite.prepare('SELECT count(*) AS n FROM management_operations').get().n===1);
  const saved=JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations').get().document);
  assert.deepEqual(saved.lines.map(l=>[l.id,l.qty]),[['123',3],['124',6],['125',9]]);
 }finally{dom?.window.close();f.close();}
});

test('compiled administrative panel lists native clients, submits, revises and publishes a real persisted budget',async()=>{
 const f=managementFixture();let dom;try{
  dom=await browser(f,{admin:true});const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-selected-client]')&&$('[data-selection="123"]'));
  const client=$('[data-selected-client]');client.value='42';client.dispatchEvent(new w.Event('change',{bubbles:true}));
  const input=$('[data-selection="123"]');input.value='18';input.dispatchEvent(new w.Event('change',{bubbles:true}));
  $('[data-action="review"]').click();await waitFor(()=>$('[data-form="create"]'));
  $('[data-form="create"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>$('[data-action="edit"]'));
  $('[data-action="edit"]').click();const form=$('[data-form="command"]');form.querySelector('[name="price-123"]').value='9.50';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>!$('dialog').open);
  $('[data-action="publish"]').click();$('[data-form="command"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await waitFor(()=>!$('dialog').open&&w.document.body.textContent.includes('Presupuesto publicado'));
  const doc=JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations').get().document);
  assert.equal(doc.snapshot.usd,17100);assert.equal(doc.snapshot.ars,25650000);assert.equal(doc.versions.length,1);
  assert.ok(f.calls.every(c=>!c.query.includes('mutation')));
 }finally{dom?.window.close();f.close();}
});

async function createRequest(f,qty){
 const state=await(await f.call('/state')).json(),lines=[{id:'123',qty}];
 const estimate=await(await f.call('/estimate',{lines,csrf:state.csrf})).json();
 const response=await f.call('/create',{requestId:crypto.randomUUID(),lines,observed:estimate.observed,stockAccepted:true,method:'Transferencia en pesos',personalization:'No',csrf:state.csrf});
 assert.equal(response.status,201);return (await response.json()).record;
}

for(const admin of [false,true])test(`automatic ${admin?'administrator':'customer'} operation filters preserve typing and apply without submitting`,async()=>{
 const f=managementFixture();let dom;try{
  const first=await createRequest(f,3),second=await createRequest(f,6);
  await f.call('/command',{id:second.id,version:second.version,commandId:crypto.randomUUID(),action:'cancel',reason:'Prueba local'},{admin:true});
  dom=await browser(f,{admin});const w=dom.window,$=s=>w.document.querySelector(s),rows=()=>w.document.querySelectorAll(admin?'tbody tr':'.quote-card');
  assert.equal($('.account-crumb'),null);
  w.location.hash=admin?'#/operaciones':'#/pedidos';await waitFor(()=>$('[data-form="filter"]'));
  assert.equal(rows().length,2);assert.equal($('[data-form="filter"] button'),null);
  let input=$('[data-form="filter"] [name="q"]');input.focus();input.value='TeRmO';input.setSelectionRange(2,2);
  input.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(()=>w.location.hash.includes('q=TeRmO'));
  input=$('[data-form="filter"] [name="q"]');assert.equal(w.document.activeElement,input);assert.equal(input.value,'TeRmO');assert.equal(input.selectionStart,2);assert.equal(rows().length,2);
  if(admin){
   const select=$('[name="estado"]');select.value='Cancelada';select.dispatchEvent(new w.Event('change',{bubbles:true}));await waitFor(()=>rows().length===1);
   assert.ok($(`a[href="#/operaciones/${second.id}"]`));
   input=$('[data-form="search"] [name="q"]');input.focus();input.value=String(first.number);input.dispatchEvent(new w.Event('input',{bubbles:true}));
   await waitFor(()=>w.location.hash.includes('q='+first.number));assert.equal(rows().length,0);assert.equal($('[name="estado"]').value,'Cancelada');assert.equal(w.document.activeElement,$('[data-form="search"] [name="q"]'));
  }else{
   input.value='No existe';input.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(()=>rows().length===0);
   input=$('[data-form="filter"] [name="q"]');input.value='';input.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(()=>rows().length===2);
   $('a[href="#/pedidos?grupo=pendientes"]').click();await waitFor(()=>rows().length===1);assert.ok($(`a[href="#/operaciones/${first.id}"]`));
  }
 }finally{dom?.window.close();f.close();}
});

for(const admin of [false,true])test(`automatic ${admin?'administrator':'customer'} product searches debounce, retain selection and handle empty results`,async()=>{
 const f=managementFixture();let dom;try{
  const graphql=f.api.graphql;f.api.graphql=async(query,variables)=>{
   const data=await graphql(query,variables);
   if(query.includes('ManagementCatalog')&&variables.query==='Sin resultados')data.productVariants.nodes=[];
   return data;
  };
  dom=await browser(f,{admin});const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-selection="123"]'));
  $('[data-selection="123"]').value='35';$('[data-selection="123"]').dispatchEvent(new w.Event('input',{bubbles:true}));
  let input=$('[data-form="catalog-search"] input');assert.equal($('[data-form="catalog-search"] button[type="submit"], [data-form="catalog-search"] button:not([type])'),null);input.focus();
  const initial=f.calls.filter(c=>c.query.includes('ManagementCatalog')).length;
  for(const q of ['Sin','Sin resultados']){input.value=q;input.dispatchEvent(new w.Event('input',{bubbles:true}));}
  await waitFor(()=>w.document.body.textContent.includes('No hay productos para esta búsqueda.'));
  assert.equal(f.calls.filter(c=>c.query.includes('ManagementCatalog')).length,initial+1);
  input=$('[data-form="catalog-search"] input');assert.equal(input.value,'Sin resultados');assert.equal(w.document.activeElement,input);assert.match($('[data-selection-total]').textContent,/35 unidades/);
  input.value='';input.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(()=>$('[data-selection="123"]'));
  assert.equal($('[data-selection="123"]').value,'35');
 }finally{dom?.window.close();f.close();}
});

test('automatic client search ignores stale replies and preserves the newest input',async()=>{
 const f=managementFixture();let dom,release;try{
  const graphql=f.api.graphql;f.api.graphql=async(query,variables)=>{
   const data=await graphql(query,variables);
   if(query.includes('ManagementCustomers')&&variables.query==='No existe')data.customers.nodes=[];
   return data;
  };
  dom=await browser(f,{admin:true});const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/clientes';await waitFor(()=>$('[data-form="clients-search"] input'));
  assert.equal($('[data-form="clients-search"] button'),null);
  const fetch=w.fetch;let held=false;
  w.fetch=async(url,options)=>{
   const response=await fetch(url,options);
   if(new URL(url,w.location).searchParams.get('q')==='Cliente'){held=true;await new Promise(resolve=>{release=resolve;});}
   return response;
  };
  let input=$('[data-form="clients-search"] input');input.focus();input.value='Cliente';input.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(()=>held);
  input.value='No existe';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  await waitFor(()=>w.location.hash.includes('No+existe'));
  release();await new Promise(resolve=>w.setTimeout(resolve,30));
  input=$('[data-form="clients-search"] input');assert.equal(input.value,'No existe');assert.equal(w.document.activeElement,input);assert.equal(w.document.querySelectorAll('tbody tr').length,0);
  input.value='';input.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(()=>w.document.querySelectorAll('tbody tr').length===1);
 }finally{release?.();dom?.window.close();f.close();}
});

test('customer filters native collections automatically, combines text and pagination, and retains quantities across collections',async()=>{
 const f=managementFixture();let dom;try{
  const cup=structuredClone(f.variants[0]);cup.id='gid://shopify/ProductVariant/124';cup.product.id='gid://shopify/Product/2';cup.product.title='Vaso';cup.inventoryQuantity=20;f.variants.push(cup);
  const graphql=f.api.graphql;f.api.graphql=async(query,variables)=>{
   const data=await graphql(query,variables);
   if(query.includes('ManagementCatalog')){
    if(variables.query?.includes('collection:10'))data.productVariants.nodes=data.productVariants.nodes.filter(v=>v.id.endsWith('/123'));
    if(variables.query?.includes('collection:20')){
     data.productVariants.nodes=variables.after?[]:data.productVariants.nodes.filter(v=>v.id.endsWith('/124'));
     data.productVariants.pageInfo={hasNextPage:!variables.after,endCursor:'vasos-next'};
    }
   }
   return data;
  };
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-action="collection"][data-collection="20"]'));
  assert.deepEqual([...w.document.querySelectorAll('[data-action="collection"]')].map(b=>b.textContent),['Todas','Termos','Vasos']);
  assert.doesNotMatch($('main').textContent,/Elegí productos y cantidades para preparar|Disponibilidad sujeta a revisión/);
  assert.equal($('.customer-main .footer'),null);assert.match($('main').textContent,/Stock cero/);
  $('[data-selection="123"]').value='35';$('[data-selection="123"]').dispatchEvent(new w.Event('input',{bubbles:true}));
  $('[data-action="collection"][data-collection="20"]').click();
  await waitFor(()=>!$('[data-selection="123"]')&&$('[data-selection="124"]'));
  assert.equal($('[data-action="collection"][data-collection="20"]').getAttribute('aria-pressed'),'true');
  $('[data-selection="124"]').value='6';$('[data-selection="124"]').dispatchEvent(new w.Event('input',{bubbles:true}));
  const input=$('[data-form="catalog-search"] [name="q"]');input.value='Vaso';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  await waitFor(()=>w.location.hash.includes('q=Vaso'));assert.equal($('[name="collection"]').value,'20');
  assert.match(f.calls.filter(c=>c.query.includes('ManagementCatalog')).at(-1).variables.query,/collection:20 AND \(Vaso\)/);
  $('[data-action="more-products"]').click();await waitFor(()=>!$('[data-action="more-products"]'));
  const request=f.calls.filter(c=>c.query.includes('ManagementCatalog')).at(-1);assert.equal(request.variables.after,'vasos-next');assert.equal(request.variables.query,'collection:20 AND (Vaso)');
  $('[data-action="collection"][data-collection=""]').click();await waitFor(()=>$('[data-selection="123"]'));
  assert.equal($('[data-selection="123"]').value,'35');assert.equal($('[data-selection="124"]').value,'6');assert.match($('[data-selection-total]').textContent,/41 unidades/);
 }finally{dom?.window.close();f.close();}
});

test('customer cart-style rows update quantities, tiered unit prices and totals and clear selections without submitting',async()=>{
 const f=managementFixture();let dom;try{
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  assert.equal($('.customer-nav a').textContent.trim(),'Dashboard');
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-selection="123"]'));
  assert.match($('.quote-cart-head').textContent,/ProductoCantidadSubtotal/);assert.doesNotMatch($('main').textContent,/Por unidad ARS/);
  const input=$('[data-selection="123"]');input.value='34';input.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.match($('[data-product-price="123"]').textContent,/16\.500/);
  $('[data-action="quantity-plus"]').click();assert.equal(input.value,'35');assert.match($('[data-product-price="123"]').textContent,/15\.000/);assert.match($('[data-line-total="123"]').textContent,/525\.000/);
  $('[data-action="quantity-minus"]').click();assert.equal(input.value,'34');assert.match($('[data-line-total="123"]').textContent,/561\.000/);
  $('[data-action="selection-remove"]').click();assert.equal(input.value,'0');assert.match($('[data-selection-total]').textContent,/0 unidades/);assert.match($('[data-line-total="123"]').textContent,/0,00/);
  assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM management_operations').get().n,0);
 }finally{dom?.window.close();f.close();}
});

test('customer can add, edit, choose and remove delivery addresses from the compiled profile interface',async()=>{
 const f=managementFixture();let dom;try{
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/perfil';await waitFor(()=>$('[data-action="address-add"]'));
  async function saveAddress(label){
   $('[data-action="address-add"]').click();const form=$('[data-form="address"]');
   for(const [key,value]of Object.entries({label,address1:'Calle de prueba 123',city:'Localidad de prueba',postalCode:'1000'}))form.querySelector(`[name="${key}"]`).value=value;
   form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>!$('dialog').open);
  }
  await saveAddress('Depósito de prueba');assert.equal(w.document.querySelectorAll('.address-card').length,1);
  await saveAddress('Sucursal de prueba');assert.equal(w.document.querySelectorAll('.address-card').length,2);
  $('[data-action="address-default"]').click();await waitFor(()=>$('[data-management-toast]').textContent.includes('principal actualizada'));
  const stored=JSON.parse(f.native.quoteProfile.value);assert.equal(stored.deliveryAddresses.find(a=>a.isDefault).label,'Sucursal de prueba');
  $('[data-action="address-edit"]').click();const form=$('[data-form="address"]');form.querySelector('[name="address1"]').value='Nueva calle de prueba 456';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>!$('dialog').open);assert.match($('.address-grid').textContent,/Nueva calle de prueba 456/);
  $('[data-action="address-delete"]').click();$('[data-form="address-remove"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>w.document.querySelectorAll('.address-card').length===1);
 }finally{dom?.window.close();f.close();}
});

test('published budgets show a live countdown and move to expired state without restarting the deadline',async()=>{
 const f=managementFixture();let dom;try{
  const record=await createRequest(f,3);
  const response=await f.call('/command',{id:record.id,version:record.version,commandId:crypto.randomUUID(),action:'publish',terms:'HOURS_24'},{admin:true});assert.equal(response.status,200);
  const row=f.sqlite.prepare('SELECT document FROM management_operations WHERE id=?').get(record.id),saved=JSON.parse(row.document);
  saved.snapshot.due=new Date(Date.now()+60000).toISOString();f.sqlite.prepare('UPDATE management_operations SET document=? WHERE id=?').run(JSON.stringify(saved),record.id);
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  assert.ok($('[data-quote-countdown]'));assert.match($('[data-quote-countdown]').textContent,/Vence en/);
  w.location.hash='#/pedidos';await waitFor(()=>$('[data-form="filter"]'));assert.match($('[data-quote-countdown]').textContent,/Vence en/);
  const original=w.Date.now;w.Date.now=()=>original()+61000;
  await waitFor(()=>$('[data-quote-countdown]')?.textContent==='Cotización vencida');
  assert.ok($('[data-action="requote"]'));
  assert.equal(JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations WHERE id=?').get(record.id).document).snapshot.due,saved.snapshot.due);
 }finally{dom?.window.close();f.close();}
});

test('dashboard status links retrieve old matching orders and retain the state while searching',async()=>{
 const f=managementFixture();let dom;try{
  const record=await createRequest(f,3);
  const published=await f.call('/command',{id:record.id,version:record.version,commandId:crypto.randomUUID(),action:'publish',terms:'HOURS_24'},{admin:true});assert.equal(published.status,200);
  const template=JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations WHERE id=?').get(record.id).document);
  const insert=f.sqlite.prepare('INSERT INTO management_operations(id,customer,version,created,updated,document) VALUES(?,?,?,?,?,?)');
  for(let i=0;i<55;i++){
   const r={...structuredClone(template),id:crypto.randomUUID(),snapshot:null,commercial:'open'};
   insert.run(r.id,'42',1,r.created,r.created,JSON.stringify(r));
  }
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  assert.equal($('[data-quote-countdown]'),null,'old active budget is outside the recent dashboard page');
  $('a[href="#/pedidos?estado=Vigente"]').click();await waitFor(()=>$('[data-quote-countdown]'));
  assert.equal(w.document.querySelectorAll('.quote-card').length,1);assert.equal($('[name="estado"]').value,'Vigente');
  const search=$('[data-form="filter"] [name="q"]');search.value='Termo';search.dispatchEvent(new w.Event('input',{bubbles:true}));
  await waitFor(()=>w.location.hash.includes('q=Termo'));assert.ok(w.location.hash.includes('estado=Vigente'));assert.equal(w.document.querySelectorAll('.quote-card').length,1);
  $('.customer-nav a[href="#/inicio"]').click();await waitFor(()=>$('h1')?.textContent==='Dashboard');assert.equal($('[data-quote-countdown]'),null);
 }finally{dom?.window.close();f.close();}
});

test('customer summary lists selected variants, applies grouped tiers and updates USD and ARS totals with quantity controls',async()=>{
 const f=managementFixture();let dom;try{
  const second=structuredClone(f.variants[0]);second.id='gid://shopify/ProductVariant/124';second.title='Plateado';second.sku='TER-PLA';f.variants.push(second);
  dom=await browser(f);const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-selection="124"]'));
  assert.equal($('[data-customer-selection] [data-action="review"]').disabled,true);
  for(const [id,qty]of [['123',10],['124',8]]){const input=$(`[data-selection="${id}"]`);input.value=String(qty);input.dispatchEvent(new w.Event('input',{bubbles:true}));}
  assert.equal(w.document.querySelectorAll('.selection-item').length,2);
  assert.match($('.selection-items').textContent,/10 × TER-NEG/);assert.match($('.selection-items').textContent,/8 × TER-PLA/);assert.doesNotMatch($('.selection-items').textContent,/Termo|Plateado/);
  assert.match($('[data-summary-usd]').textContent,/198,00/);assert.match($('[data-summary-ars]').textContent,/297\.000,00/);
  assert.equal($('[data-customer-selection] [data-action="review"]').disabled,false);
  assert.match($('.selection-disclaimer').textContent,/No se realiza ningún pago/);
  $('[data-action="quantity-plus"][data-variant="123"]').click();assert.match($('[data-summary-usd]').textContent,/209,00/);
  $('[data-action="selection-remove"][data-variant="124"]').click();assert.equal(w.document.querySelectorAll('.selection-item').length,1);assert.match($('[data-summary-usd]').textContent,/132,00/);
  assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM management_operations').get().n,0);
 }finally{dom?.window.close();f.close();}
});

test('restored selections outside the visible catalog hydrate real product data and use the server rounding rule',async()=>{
 const f=managementFixture();let dom;try{
  f.setRate(1280.1234);
  const other=structuredClone(f.variants[0]);other.id='gid://shopify/ProductVariant/124';other.product.id='gid://shopify/Product/2';other.product.title='Vaso';f.variants.push(other);
  const graphql=f.api.graphql;f.api.graphql=async(query,variables)=>{
   const data=await graphql(query,variables);
   if(query.includes('ManagementCatalog')&&variables.query==='Vaso')data.productVariants.nodes=data.productVariants.nodes.filter(v=>v.id.endsWith('/124'));
   return data;
  };
  dom=await browser(f,{initialSelection:{123:8}});const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar?q=Vaso';await waitFor(()=>$('[data-summary-usd]'));
  assert.equal($('[data-selection="123"]'),null);assert.ok($('[data-selection="124"]'));
  assert.match($('.selection-items').textContent,/8 × TER-NEG/);assert.match($('[data-summary-usd]').textContent,/96,00/);
  const state=await(await f.call('/state')).json(),estimate=await(await f.call('/estimate',{lines:[{id:'123',qty:8}],csrf:state.csrf})).json();
  const expected=new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(estimate.quote.ars/100)+' ARS aprox.';
  assert.equal($('[data-summary-ars]').textContent,expected);
  assert.ok(f.calls.some(c=>c.query.includes('ManagementVariants')&&c.variables.ids.includes('gid://shopify/ProductVariant/123')));
  $('[data-action="collection"][data-collection="20"]').click();await waitFor(()=>w.location.hash.includes('collection=20'));
  assert.match($('.selection-items').textContent,/8 × TER-NEG/);assert.match($('[data-summary-usd]').textContent,/96,00/);
 }finally{dom?.window.close();f.close();}
});

test('unavailable saved products are marked for review and can be removed from the summary',async()=>{
 const f=managementFixture();let dom;try{
  f.variants.length=0;dom=await browser(f,{initialSelection:{123:8}});const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cotizar';await waitFor(()=>$('[data-summary-usd]'));
  assert.equal($('[data-summary-usd]').textContent,'Importe a revisar');assert.match($('.selection-items').textContent,/Producto por verificar/);
  $('.selection-items [data-action="selection-remove"]').click();assert.match($('[data-summary-usd]').textContent,/0,00/);assert.equal($('.selection-item'),null);assert.equal($('[data-customer-selection] [data-action="review"]').disabled,true);
 }finally{dom?.window.close();f.close();}
});

test('customer dashboard, profile receipt upload and staff approval update one shared account without crediting an unverified report',async()=>{
 const f=managementFixture();let customer,staff;try{
  let r=await createRequest(f,3);
  const cmd=async(action,fields={})=>{const response=await f.call('/command',{id:r.id,version:r.version,commandId:crypto.randomUUID(),action,...fields},{admin:true});assert.equal(response.status,200);r=(await response.json()).record;};
  await cmd('publish',{terms:'HOURS_24'});await cmd('confirm');
  await cmd('payment',{amount:'6.00',currency:'USD',method:'Efectivo en dólares',date:new Date().toISOString()});
  customer=await browser(f);const w=customer.window,$=s=>w.document.querySelector(s);
  assert.match($('[data-account-net]').textContent,/30,00/);
  w.location.hash='#/perfil';await waitFor(()=>$('[data-action="report-payment"]'));
  $('[data-action="report-payment"]').click();const form=$('[data-form="ledger"]');
  form.elements.amount.value='15000.00';
  Object.defineProperty(form.querySelector('[name="receiptFile"]'),'files',{value:[new w.File(['%PDF-1.4\nfixture'],'prueba.pdf',{type:'application/pdf'})]});
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>!$('dialog').open&&w.document.body.textContent.includes('Por verificar'));
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM management_payment_files').get().n,1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM management_receipts').get().n,1,'only the initial verified payment exists');
  staff=await browser(f,{admin:true});const a=staff.window,$a=s=>a.document.querySelector(s);
  a.location.hash='#/pagos';await waitFor(()=>$a('[data-action="approve-report"]'));
  $a('[data-action="approve-report"]').click();await waitFor(()=>$a('[data-form="ledger"]'));
  $a('[data-form="ledger"]').dispatchEvent(new a.Event('submit',{bubbles:true,cancelable:true}));
  await waitFor(()=>!$a('dialog').open&&f.sqlite.prepare('SELECT COUNT(*) AS n FROM management_receipts').get().n===2);
  w.location.hash='#/cuenta';await waitFor(()=>$('[data-account-order]'));
  assert.match($('[data-account-net]').textContent,/20,00/);assert.match(w.document.body.textContent,/Acreditado/);
 }finally{customer?.window.close();staff?.window.close();f.close();}
});

test('staff account payment clears multiple delivered orders, shows excess credit and preserves finalized status and shipping checkbox',async()=>{
 const f=managementFixture();let dom;try{
  let first;
  for(const qty of [3,4,5]){
   let r=await createRequest(f,qty);
   for(const [action,fields]of [['publish',{terms:'HOURS_24'}],['confirm',{}],['stage',{stage:'Entregado',allowDebt:true}]]){
    const response=await f.call('/command',{id:r.id,version:r.version,commandId:crypto.randomUUID(),action,...fields},{admin:true});assert.equal(response.status,200);r=(await response.json()).record;
   }
   first||=r;
  }
  const shipping=await f.call('/command',{id:first.id,version:first.version,commandId:crypto.randomUUID(),action:'adjust',kind:'shipping',amount:'10000.00',reason:'Envío acordado'},{admin:true});assert.equal(shipping.status,200);
  dom=await browser(f,{admin:true});const w=dom.window,$=s=>w.document.querySelector(s);
  w.location.hash='#/cuenta?cliente=42';await waitFor(()=>$('[data-action="account-payment"]'));
  assert.match($('[data-account-net]').textContent,/144,00/);
  $('[data-action="account-payment"]').click();const form=$('[data-form="ledger"]');
  form.elements.amount.value='150.00';form.elements.method.value='Efectivo en dólares';form.elements.method.dispatchEvent(new w.Event('change',{bubbles:true}));
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await waitFor(()=>!$('dialog').open&&$('[data-account-net]')?.textContent.includes('6,00'));
  assert.match(w.document.body.textContent,/Saldo a favor/);assert.equal(w.document.querySelectorAll('[data-account-order]').length,0);
  for(const row of f.sqlite.prepare('SELECT document FROM management_operations').all())assert.equal(JSON.parse(row.document).commercial,'closed');
  w.location.hash='#/operaciones/'+first.id;await waitFor(()=>$('[data-charge]'));
  const checkbox=$('[data-charge]');checkbox.checked=true;checkbox.dispatchEvent(new w.Event('change',{bubbles:true}));
  await waitFor(()=>JSON.parse(f.sqlite.prepare('SELECT document FROM management_operations WHERE id=?').get(first.id).document).charges[0].paid);
 }finally{dom?.window.close();f.close();}
});
