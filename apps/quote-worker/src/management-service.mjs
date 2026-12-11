import { InputError, json, bodyOf, uuid, hash, cents } from './quote-domain.mjs';
import { estimate, newOperation, applyCommand, customerView, expired, clean, TERMS, quantity } from './management-domain.mjs';
import { managementProducts, managementCustomer, managementCustomers, managementCollections } from './management-shopify.mjs';
import { validateProfile } from './profile-fields.mjs';
import { accountProfile } from './account-profile.mjs';

import {handleLedger,ledgerState,accountVersion,accountLock,operationWrite,atomic} from './management-ledger-service.mjs';
const encoder=new TextEncoder();
const HOUR=3600000;
const one=(db,sql,...values)=>db.prepare(sql).bind(...values).first();
const all=async(db,sql,...values)=>(await db.prepare(sql).bind(...values).all()).results;
const run=(db,sql,...values)=>db.prepare(sql).bind(...values).run();
const hydrate=row=>({...JSON.parse(row.document),number:row.number,version:row.version});
export async function managementCsrf(env,customer,expires=Date.now()+15*60000) {
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.SHOPIFY_API_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',key,encoder.encode(`management:${env.SHOPIFY_SHOP}:${customer}:${expires}`));
  return `${expires}.${Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')}`;
}
async function verifyCsrf(env,customer,token) {
  const [expiry,value]=String(token||'').split('.'),expires=Number(expiry);
  if(!Number.isSafeInteger(expires)||expires<Date.now()||expires>Date.now()+16*60000||!/^[a-f0-9]{64}$/.test(value||''))throw new InputError('Actualizá tu cuenta antes de continuar.',403);
  const expected=(await managementCsrf(env,customer,expires)).split('.')[1];
  const a=encoder.encode(value),b=encoder.encode(expected);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  if(diff)throw new InputError('Actualizá tu cuenta antes de continuar.',403);
}
export async function managementSettings(env) {
  const row=await one(env.DB,'SELECT * FROM management_settings WHERE id=1');
  if(!row)throw new InputError('Falta aplicar la migración de gestión.',503);
  return {...JSON.parse(row.document),version:row.version};
}
export async function managementRate(env,shopify,now=Date.now()) {
  let saved=await one(env.DB,'SELECT * FROM management_rate WHERE id=1');
  // One upstream refresh per minute across requests. A failed request does not
  // refresh fetched: age is always the time of the last successful response.
  if(!saved||now-saved.attempted>=60000){
    const claimed=saved?await run(env.DB,'UPDATE management_rate SET attempted=? WHERE id=1 AND attempted=?',now,saved.attempted):null;
    if(!saved||claimed.meta.changes){
      try{
        const response=await shopify.fetch('https://api.bluelytics.com.ar/v2/latest',{signal:AbortSignal.timeout(5000),cache:'no-store'});
        if(!response.ok)throw new Error('rate');
        const value=Number((await response.json()).blue?.value_sell);
        if(!Number.isFinite(value)||value<=0||value>1e9)throw new Error('rate');
        await run(env.DB,'INSERT INTO management_rate(id,rate,fetched,attempted) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET rate=excluded.rate,fetched=excluded.fetched,attempted=excluded.attempted',value,now,now);
        saved={rate:value,fetched:now,attempted:now};
      }catch{
        // Record an initial outage too, so a configured fallback only becomes
        // available after two hours and failed visitors do not hammer upstream.
        if(!saved){
          await run(env.DB,'INSERT OR IGNORE INTO management_rate(id,rate,fetched,attempted) VALUES(1,0,?,?)',now,now);
          saved=await one(env.DB,'SELECT * FROM management_rate WHERE id=1');
        }
      }
    }
  }
  if(saved?.rate>0&&now-saved.fetched<=HOUR)return {value:saved.rate,source:'Bluelytics · Blue vendedor',capturedAt:new Date(saved.fetched).toISOString(),available:true};
  if(saved?.rate>0&&now-saved.fetched<2*HOUR)return {value:saved.rate,source:'Última tasa válida · Bluelytics',capturedAt:new Date(saved.fetched).toISOString(),available:true,stale:true,warning:'No pudimos actualizar el dólar. Se utiliza la última tasa válida, con más de una hora de antigüedad.'};
  const settings=await managementSettings(env);
  if(saved&&now-saved.fetched>=2*HOUR&&Number.isFinite(settings.fallbackRate)&&settings.fallbackRate>0)return {value:settings.fallbackRate,source:'Respaldo configurado por Comprabox',capturedAt:new Date(saved.fetched).toISOString(),available:true,fallback:true};
  return {value:null,available:false,source:'Sin tasa vigente',capturedAt:saved?new Date(saved.fetched).toISOString():null};
}
async function recordFor(env,id,identity) {
  uuid(id);const row=await one(env.DB,'SELECT * FROM management_operations WHERE id=?',id);
  if(!row||(!identity.admin&&row.customer!==identity.customer))throw new InputError('No encontramos esta operación.',404);
  return hydrate(row);
}
export async function handleManagement(request,env,shopify,identity,path) {
  if(env.MANAGEMENT_ENABLED!=='true')throw new InputError('La nueva gestión todavía no está habilitada.',503);
  const url=new URL(request.url),admin=!!identity.admin,owner=identity.customer;
  if(!admin&&!owner)throw new InputError('Iniciá sesión.',401);
  // Shopify write scopes include read access to the same resource. Online
  // tokens can therefore return write_customers without a separate read entry.
  if(admin&&!shopify.staffScopes?.has('read_customers')&&!shopify.staffScopes?.has('write_customers'))throw new InputError('Tu usuario necesita permiso para consultar clientes.',403);
  const projection=r=>admin?r:customerView(r);
  if(admin&&path==='/profile'){
    const customer=url.searchParams.get('customer');
    if(!/^[1-9]\d{0,19}$/.test(customer||''))throw new InputError('Cliente inválido.');
    if(request.method==='POST'&&!shopify.staffScopes?.has('write_customers'))throw new InputError('Tu usuario necesita permiso para editar clientes.',403);
    return accountProfile(request,env,shopify,customer);
  }
  if(request.method==='GET'){
    if(['/account','/payment-reports','/payment-file'].includes(path))return await handleLedger({request,env,identity,path,rate:await managementRate(env,shopify)});
    if(path==='/state'){
      const cursor=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
      if(!Number.isSafeInteger(cursor)||cursor<1)throw new InputError('Página inválida.');
      const filter=admin?'':url.searchParams.get('estado')||'';
      if(filter&&!['Por revisar','Vigente','Vencida','Confirmada','Cancelada','Finalizada'].includes(filter))throw new InputError('Estado inválido.');
      const classification=`CASE WHEN json_extract(document,'$.commercial')='cancelled' THEN 'Cancelada' WHEN (json_extract(document,'$.commercial')='closed' OR json_extract(document,'$.stage')='Entregado') THEN 'Finalizada' WHEN json_extract(document,'$.snapshot.due') IS NOT NULL AND json_extract(document,'$.snapshot.due')<=? AND (SELECT COALESCE(SUM(json_extract(value,'$.usd')),0) FROM json_each(json_extract(document,'$.payments')) WHERE json_extract(value,'$.reversedAt') IS NULL)=0 THEN 'Vencida' WHEN json_extract(document,'$.commercial')='agreed' AND (SELECT COALESCE(SUM(json_extract(value,'$.usd')),0) FROM json_each(json_extract(document,'$.payments')) WHERE json_extract(value,'$.reversedAt') IS NULL)>0 THEN 'Confirmada' WHEN json_extract(document,'$.snapshot') IS NOT NULL THEN 'Vigente' ELSE 'Por revisar' END`;
      const rows=await all(env.DB,`SELECT * FROM management_operations WHERE number<? ${admin?'':'AND customer=?'} ${filter?`AND (${classification})=?`:''} ORDER BY number DESC LIMIT 51`,cursor,...(admin?[]:[owner]),...(filter?[new Date().toISOString(),filter]:[]));
      const records=rows.slice(0,50).map(hydrate).map(projection),settings=await managementSettings(env);
      const stats=await one(env.DB,`WITH items AS (SELECT json_extract(document,'$.commercial') AS commercial,json_extract(document,'$.stage') AS stage,json_extract(document,'$.snapshot') AS snapshot,json_extract(document,'$.snapshot.due') AS due,(SELECT COALESCE(SUM(json_extract(value,'$.usd')),0) FROM json_each(json_extract(document,'$.payments')) WHERE json_extract(value,'$.reversedAt') IS NULL) AS paid FROM management_operations ${admin?'':'WHERE customer=?'}) SELECT COALESCE(SUM(snapshot IS NULL AND commercial='open'),0) AS pending,COALESCE(SUM(snapshot IS NOT NULL AND commercial IN ('open','agreed') AND paid=0 AND stage!='Entregado' AND (due IS NULL OR due> ?)),0) AS active,COALESCE(SUM(due IS NOT NULL AND due<= ? AND paid=0 AND stage!='Entregado' AND commercial NOT IN ('cancelled','closed')),0) AS expired,COALESCE(SUM(commercial='agreed' AND paid>0 AND stage!='Entregado'),0) AS confirmed FROM items`,...(admin?[]:[owner]),new Date().toISOString(),new Date().toISOString());
      const counts=admin?[]:await all(env.DB,`WITH items AS (SELECT json_extract(document,'$.commercial') AS commercial,json_extract(document,'$.stage') AS stage,json_extract(document,'$.snapshot') AS snapshot,json_extract(document,'$.snapshot.due') AS due,(SELECT COALESCE(SUM(json_extract(value,'$.usd')),0) FROM json_each(json_extract(document,'$.payments')) WHERE json_extract(value,'$.reversedAt') IS NULL) AS paid FROM management_operations WHERE customer=?) SELECT CASE WHEN commercial='cancelled' THEN 'Cancelada' WHEN commercial='closed' OR stage='Entregado' THEN 'Finalizada' WHEN due IS NOT NULL AND due<=? AND paid=0 THEN 'Vencida' WHEN commercial='agreed' AND paid>0 THEN 'Confirmada' WHEN snapshot IS NOT NULL THEN 'Vigente' ELSE 'Por revisar' END AS status,COUNT(*) AS count FROM items GROUP BY status`,owner,new Date().toISOString());
      const currentRate=await managementRate(env,shopify);
      return json({records,stats,serverTime:new Date().toISOString(),...(!admin?{statusCounts:Object.fromEntries(counts.map(r=>[r.status,r.count])),account:await ledgerState(env,owner,currentRate,false)}:{}),nextCursor:rows.length>50?records.at(-1).number:null,settings:admin?settings:{whatsapp:settings.whatsapp},rate:currentRate,...(!admin?{csrf:await managementCsrf(env,owner)}:{})});
    }
    if(path==='/request'){
      const id=uuid(url.searchParams.get('id'));
      const row=await one(env.DB,'SELECT * FROM management_operations WHERE id=? OR id=(SELECT operation_id FROM management_request_aliases WHERE id=? AND customer=?)',id,id,owner||'');
      if(!row||(!admin&&row.customer!==owner))return json({state:'not_found'});
      return json({state:'created',record:projection(hydrate(row))});
    }
    if(path==='/record')return json({record:projection(await recordFor(env,url.searchParams.get('id'),identity))});
    if(path==='/collections')return json(await managementCollections(shopify,env));
    if(path==='/catalog')return json(await managementProducts(shopify,env,url.searchParams.has('ids')?{ids:url.searchParams.get('ids').split(',')}:{search:url.searchParams.get('q')||'',after:url.searchParams.get('after')||null,collection:url.searchParams.get('collection')||''}));
    if(path==='/clients'&&admin)return json(await managementCustomers(shopify,url.searchParams.get('q')||'',url.searchParams.get('after')||null));
    throw new InputError('Ruta no encontrada.',404);
  }
  if(request.method!=='POST')throw new InputError('Método no permitido.',405);
  const body=await bodyOf(request,path==='/payment-report'?1500000:65536);
  if(!admin)await verifyCsrf(env,owner,body.csrf);
  if(admin&&!shopify.staffScopes?.has('write_draft_orders'))throw new InputError('Tu usuario necesita permiso de gestión de borradores para modificar operaciones.',403);
  const actor=admin?`Personal Shopify ${shopify.staffId||''}`:`Cliente ${owner}`;
  if(env.ACCOUNT_WRITES_ENABLED==='false'&&(['/account-payment','/apply-credit','/reverse-payment','/payment-report','/reject-payment'].includes(path)||path==='/command'&&['payment','adjust','charge-paid','stage'].includes(body.action)))throw new InputError('Los registros de cuenta están pausados. Conservá el comprobante y volvé a intentar.',503);
  if(['/account-payment','/apply-credit','/reverse-payment','/payment-report','/reject-payment'].includes(path)){
    if(admin&&path==='/account-payment')await managementCustomer(shopify,body.customer);
    return await handleLedger({request,env,identity,path,body,actor,rate:await managementRate(env,shopify)});
  }
  if(path==='/settings'&&admin){
    const prior=await managementSettings(env);
    if(body.version!==prior.version)throw new InputError('Los ajustes cambiaron. Actualizá antes de guardar.',409);
    const fallbackRate=body.fallbackRate==null?null:Number(body.fallbackRate),whatsapp=clean(body.whatsapp||'',20);
    if(fallbackRate!==null&&(!Number.isFinite(fallbackRate)||fallbackRate<=0||fallbackRate>1e9))throw new InputError('Ingresá un dólar de respaldo válido.');
    if(whatsapp&&!/^[1-9]\d{7,14}$/.test(whatsapp))throw new InputError('Ingresá el WhatsApp con código de país, sin +.');
    if(!TERMS.some(([t])=>t===body.defaultTerms))throw new InputError('Vigencia inválida.');
    const result=await run(env.DB,'UPDATE management_settings SET document=?,version=version+1 WHERE id=1 AND version=?',JSON.stringify({fallbackRate,whatsapp,defaultTerms:body.defaultTerms}),prior.version);
    if(!result.meta.changes)throw new InputError('Los ajustes cambiaron. Actualizá antes de guardar.',409);
    return json({settings:await managementSettings(env)});
  }
  if(['/estimate','/create','/requote'].includes(path)){
    if(env.QUOTE_ENABLED!=='true')throw new InputError('Las solicitudes están pausadas.',503);
    const customer=admin?body.customer:owner;
    const id=path==='/estimate'?null:uuid(body.requestId);
    const fingerprint=await hash({customer,selection:path==='/requote'?null:body.lines,method:body.method,personalization:body.personalization,message:body.message||'',source:body.source||null});
    async function accepted(record,duplicate=false,status=200){
      if(id){
        await run(env.DB,'INSERT OR IGNORE INTO management_request_aliases(id,customer,operation_id,payload_hash) VALUES(?,?,?,?)',id,customer,record.id,fingerprint);
        const alias=await one(env.DB,'SELECT * FROM management_request_aliases WHERE id=?',id);
        if(alias.customer!==customer||alias.payload_hash!==fingerprint)throw new InputError('El identificador pertenece a otra solicitud.',409);
      }
      return json({state:'created',record:projection(record),duplicate},status);
    }
    if(id){
      const alias=await one(env.DB,'SELECT * FROM management_request_aliases WHERE id=?',id);
      if(alias){if(alias.customer!==customer||alias.payload_hash!==fingerprint)throw new InputError('El identificador pertenece a otra solicitud.',409);return accepted(await recordFor(env,alias.operation_id,identity),true);}
      const existing=await one(env.DB,'SELECT * FROM management_operations WHERE id=?',id);
      if(existing){const record=hydrate(existing);if(record.customer!==customer||record.inputHash!==fingerprint)throw new InputError('El identificador pertenece a otra solicitud.',409);return accepted(record,true);}
    }
    const source=body.source?await recordFor(env,body.source,identity):null;
    if(path==='/requote'&&!source)throw new InputError('Elegí la cotización de origen.');
    if(source&&(source.customer!==customer||!expired(source)))throw new InputError('Esta operación ya no admite recotización.',409);
    const selection=path==='/requote'?source.lines.map(l=>({id:l.id,qty:l.qty})):body.lines;
    if(id&&source){const pending=await one(env.DB,"SELECT * FROM management_operations WHERE customer=? AND source_id=? AND json_extract(document,'$.snapshot') IS NULL AND json_extract(document,'$.commercial')='open'",customer,source.id);if(pending)return accepted(hydrate(pending),true);}
    if(!Array.isArray(selection))throw new InputError('Revisá los productos.');
    const {products}=await managementProducts(shopify,env,{ids:[...new Set(selection.map(l=>l.id))]}),rate=await managementRate(env,shopify);
    const quote=estimate(products,selection,rate.value),observed=await hash(quote);
    if(path==='/estimate')return json({quote,observed});
    if(body.observed!==observed)return json({state:'changed',quote,observed},409);
    if(quote.noStock&&body.stockAccepted!==true)return json({state:'stock',quote,observed,message:'Se solicitaron productos agotados en nuestro stock, su cotización puede ser modificada.'},409);
    const contact=await managementCustomer(shopify,customer);
    if(identity.contact){
      for(const key of ['phone','province','company','cuit'])if(!contact[key]&&typeof identity.contact[key]==='string')contact[key]=identity.contact[key];
      let validated;try{validated=validateProfile({phone:contact.phone,province:contact.province,company:contact.company,cuit:contact.cuit});}catch(error){throw new InputError(error.message);}
      Object.assign(contact,validated);
    }
    if(!contact.name||!contact.email||!/^\+[1-9]\d{7,14}$/.test(contact.phone.replace(/[\s()-]/g,''))||!contact.province)throw new InputError('Completá nombre, email, WhatsApp y provincia en Mi perfil antes de enviar.');
    const now=Date.now(),recent=await one(env.DB,'SELECT COUNT(*) AS count FROM management_operations WHERE customer=? AND created>?',customer,now-HOUR);
    if(recent.count>=20)throw new InputError('Llegaste al límite de solicitudes. Intentá más tarde.',429);
    const duplicate=await one(env.DB,"SELECT * FROM management_operations WHERE customer=? AND created>? AND json_extract(document,'$.inputHash')=? ORDER BY number DESC LIMIT 1",customer,now-600000,fingerprint);
    if(duplicate)return accepted(hydrate(duplicate),true);
    const record={...newOperation({id,customer,contact,quote,method:body.method,personalization:body.personalization,message:body.message||'',source:source?.id||null},actor,now),inputHash:fingerprint};
    await run(env.DB,"INSERT OR IGNORE INTO management_operations(id,customer,source_id,document,created,updated) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM management_operations WHERE customer=? AND created>? AND json_extract(document,'$.inputHash')=?)",id,customer,record.source,JSON.stringify(record),now,now,customer,now-600000,fingerprint);
    let row=await one(env.DB,'SELECT * FROM management_operations WHERE id=?',id);
    if(!row)row=await one(env.DB,"SELECT * FROM management_operations WHERE customer=? AND ((created>? AND json_extract(document,'$.inputHash')=?) OR (source_id=? AND json_extract(document,'$.snapshot') IS NULL AND json_extract(document,'$.commercial')='open')) ORDER BY number DESC LIMIT 1",customer,now-600000,fingerprint,record.source);
    if(!row)throw new InputError('No pudimos guardar la solicitud. Conservá la selección e intentá con el mismo identificador.',503);
    const saved=hydrate(row);
    if(saved.inputHash!==fingerprint)throw new InputError('El identificador pertenece a otra solicitud.',409);
    return accepted(saved,false,201);
  }
  if(path==='/command'){
    const prior=await recordFor(env,body.id,identity),commandId=uuid(body.commandId),fingerprint=await hash({...body,csrf:undefined});
    if(body.action==='payment'){
      if(!admin)throw new InputError('Acción no autorizada.',403);
      const result=await handleLedger({request,env,identity,path:'/account-payment',body:{...body,order:prior.id,customer:prior.customer,orderVersion:body.version},actor,rate:await managementRate(env,shopify)});
      const data=await result.json();return json({...data,record:projection(await recordFor(env,prior.id,identity))},result.status);
    }
    const previous=prior.commands.find(c=>c.id===commandId);
    if(previous){if(previous.hash!==fingerprint)throw new InputError('El identificador de la acción ya fue utilizado.',409);return json({record:projection(prior),duplicate:true});}
    if(!admin&&body.action!=='accept')throw new InputError('Acción no autorizada.',403);
    if(body.version!==prior.version)throw new InputError('La operación cambió. Actualizá antes de continuar.',409);
    const rate=body.action==='publish'?await managementRate(env,shopify):null;
    let serverLines;
    if(body.action==='edit'){
      if(!Array.isArray(body.lines)||!body.lines.length||body.lines.length>100||new Set(body.lines.map(l=>l.id)).size!==body.lines.length)throw new InputError('Elegí entre 1 y 100 variantes distintas.');
      const added=body.lines.filter(l=>!prior.lines.some(old=>old.id===l.id));
      const {products}=added.length?await managementProducts(shopify,env,{ids:added.map(l=>l.id)}):{products:[]};
      serverLines=body.lines.map(l=>{
        const old=prior.lines.find(old=>old.id===l.id),p=products.find(p=>p.id===l.id);
        if(!old&&!p)throw new InputError('Un producto ya no está disponible.');
        return {...(old||{id:p.id,productId:p.productId,title:p.name,variant:p.variant,sku:p.sku,image:p.image,stock:p.stock}),qty:quantity(l.qty),unit:cents(l.price)};
      });
    }
    const record=applyCommand(prior,body,actor,{rate:rate?.value,serverLines});
    record.commands.push({id:commandId,hash:fingerprint});
    const version=await accountVersion(env,prior.customer);
    await atomic(env,[await accountLock(env,prior.customer,version),operationWrite(env,{...record,version:prior.version})]);
    return json({record:projection(await recordFor(env,prior.id,identity))});
  }
  throw new InputError('Ruta no encontrada.',404);
}
