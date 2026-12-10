import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
import {managementFixture} from './helpers/management-fixture.mjs';
const {JSDOM}=createRequire(new URL('../../quote-service/package.json',import.meta.url))('jsdom');
const waitFor=async check=>{for(let i=0;i<150;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Browser did not finish requested action');};
async function browser(f,{admin=false}={}){
 const url=admin?'https://worker.example/admin':'https://comprabox.com.ar/apps/comprabox-quotes/account';
 const response=await f.worker.fetch(new Request(admin?url:f.signedURL('')),f.env);
 const dom=new JSDOM(await response.text(),{url,runScripts:'outside-only'}),w=dom.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;
 w.structuredClone=structuredClone;
 if(admin)w.shopify={idToken:async()=>'test-fixture-token'};
 w.fetch=async(url,options={})=>{
  const target=new URL(url,w.location),body=options.body?JSON.parse(options.body):undefined;
  if(target.pathname.endsWith('/account/profile'))return f.worker.fetch(new Request(f.signedURL('/profile'),{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env);
  const path=target.pathname.split('/management')[1]+target.search;
  return f.call(path,body,{admin});
 };
 const scriptResponse=await f.worker.fetch(new Request(admin?'https://worker.example/admin/client.js':f.signedURL('/management/client.js')),f.env);
 w.eval(await scriptResponse.text());await waitFor(()=>w.document.querySelector('h1')?.textContent.includes(admin?'El trabajo de hoy':'Tu negocio'));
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
  for(const [id,qty]of [['123',3],['124',6],['125',9]])$(`[data-selection="${id}"]`).value=String(qty);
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
