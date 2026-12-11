import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managementFixture} from './helpers/management-fixture.mjs';

function address(overrides={}) {
  return {id:crypto.randomUUID(),label:'Depósito de prueba',recipient:'Cliente de prueba',address1:'Calle de ejemplo 123',address2:'Oficina 2',city:'Localidad de prueba',province:'Buenos Aires',postalCode:'B1000',country:'Argentina',phone:'+5491112345678',instructions:'Tocar timbre',isDefault:false,...overrides};
}
function profileAPI(f) {
  return async(body,customer='42')=>f.worker.fetch(new Request(f.signedURL('/profile',customer),{method:body?'POST':'GET',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})}),f.env);
}

test('delivery addresses persist in the owner profile, support edits/default/deletion and survive unrelated profile updates',async()=>{
 const f=managementFixture();try{
  const call=profileAPI(f);let profile=(await(await call()).json()).profile;
  assert.deepEqual(profile.deliveryAddresses,[]);
  const first=address(),second=address({label:'Sucursal de prueba'});
  let response=await call({...profile,deliveryAddresses:[first,second]});assert.equal(response.status,200);
  profile=(await response.json()).profile;assert.equal(profile.deliveryAddresses.length,2);assert.equal(profile.deliveryAddresses[0].isDefault,true);
  const {deliveryAddresses,...base}=profile;
  response=await call({...base,company:'Negocio de prueba actualizado'});assert.equal(response.status,200);
  profile=(await response.json()).profile;assert.equal(profile.deliveryAddresses.length,2,'legacy forms must not erase addresses');
  response=await call({...profile,deliveryAddresses:profile.deliveryAddresses.map(a=>({...a,isDefault:a.id===second.id,...(a.id===second.id?{address1:'Nueva calle de prueba 456'}:{})}))});
  profile=(await response.json()).profile;assert.equal(profile.deliveryAddresses.find(a=>a.isDefault).id,second.id);assert.equal(profile.deliveryAddresses[1].address1,'Nueva calle de prueba 456');
  response=await call({...profile,deliveryAddresses:profile.deliveryAddresses.filter(a=>a.id!==second.id)});
  profile=(await response.json()).profile;assert.equal(profile.deliveryAddresses.length,1);assert.equal(profile.deliveryAddresses[0].isDefault,true);
  response=await call({...profile,deliveryAddresses:[]});profile=(await response.json()).profile;assert.deepEqual(profile.deliveryAddresses,[]);
  assert.ok(f.calls.filter(c=>c.query.includes('mutation')).every(c=>c.query.includes('CompraboxSaveAccountProfile')));
  assert.equal(f.calls.find(c=>c.query.includes('mutation')).variables.input.id,'gid://shopify/Customer/42');
 }finally{f.close();}
});

test('delivery address validation rejects forged owners, CSRF, malformed input and stale updates without changing the saved book',async()=>{
 const f=managementFixture();try{
  const call=profileAPI(f),profile=(await(await call()).json()).profile,entry=address({isDefault:true});
  assert.equal((await call({...profile,deliveryAddresses:[entry]},'99')).status,403);
  assert.equal((await call({...profile,csrf:'forged',deliveryAddresses:[entry]})).status,403);
  for(const values of [[{...entry,postalCode:''}],[entry,entry],[entry,address({isDefault:true})],[{...entry,address1:'Calle\nno válida'}],[{...entry,phone:'123'}]]){
   assert.equal((await call({...profile,deliveryAddresses:values})).status,422);
  }
  const saved=await call({...profile,customer:'99',deliveryAddresses:[entry]});assert.equal(saved.status,200);
  const stored=JSON.parse(f.native.quoteProfile.value);assert.equal(stored.deliveryAddresses.length,1);
  assert.equal((await call({...profile,deliveryAddresses:[]})).status,409);
  assert.deepEqual(JSON.parse(f.native.quoteProfile.value).deliveryAddresses,stored.deliveryAddresses);
  const customerMutation=f.calls.find(c=>c.query.includes('mutation'));assert.equal(customerMutation.variables.input.id,'gid://shopify/Customer/42');
 }finally{f.close();}
});
