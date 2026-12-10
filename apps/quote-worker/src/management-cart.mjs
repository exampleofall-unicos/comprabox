import {InputError,bodyOf,json,uuid,hash} from './quote-domain.mjs';
import {handleManagement,managementCsrf} from './management-service.mjs';
import {handleDraftRequest} from './draft-flow.mjs';

// Preserve Dawn's prepare/review/submit/status contract while new selections
// are registered externally. Existing native requests remain read/reconcile only.
export async function managementCart(request,env,shopify,customer){
 if(request.method!=='POST')throw new InputError('Método no permitido.',405);
 const body=await bodyOf(request),id=uuid(body.requestId),url=new URL(request.url),path=url.pathname.split('/').pop();
 if(!['prepare','submit','status'].includes(path))throw new InputError('Ruta no encontrada.',404);
 const receipt=await env.DB.prepare('SELECT * FROM management_operations WHERE id=? OR id=(SELECT operation_id FROM management_request_aliases WHERE id=? AND customer=?)').bind(id,id,customer).first();
 if(receipt){
  if(receipt.customer!==customer)throw new InputError('Solicitud no encontrada.',404);
  return json({state:'confirmed',requestId:id,name:`CBX-${receipt.number}`,reference:receipt.id,artifactId:`comprabox:operation:${receipt.id}`,kind:'external'});
 }
 const legacy=await env.DB.prepare('SELECT customer,state FROM draft_requests WHERE id=?').bind(id).first();
 if(legacy){
  if(legacy.customer!==customer)throw new InputError('Solicitud no encontrada.',404);
  if(path==='status'&&['confirmed','creating','uncertain'].includes(legacy.state)){
   const forwarded=new Request(request.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   return handleDraftRequest(forwarded,{...env,QUOTE_ARS_ON_SUBMIT:'false',QUOTE_ARS_ON_PUBLISH:'false'},shopify,{customer});
  }
  return json({state:'failed',safeToRetry:true,message:'El proceso de cotización cambió. Revisá la selección y volvé a enviarla para registrarla en Comprabox.'},409);
 }
 let prepared=await env.DB.prepare('SELECT * FROM management_preparations WHERE id=?').bind(id).first();
 if(prepared&&prepared.customer!==customer)throw new InputError('Solicitud no encontrada.',404);
 const invoke=async(path,payload,contact)=>handleManagement(new Request('https://management.internal'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,csrf:await managementCsrf(env,customer)})}),env,shopify,{customer,contact},path);
 const summary=q=>({currency:'USD',rate:q.rate,total:q.usd,totalArs:q.ars,noStock:q.noStock,changed:true,lines:q.lines.map(l=>({id:l.id,quantity:l.qty,unitPrice:l.unit,title:l.title}))});
 const ready=async(row,changed=true)=>json({state:'ready',requestId:id,summary:{...summary(JSON.parse(row.quote)),changed},token:await managementCsrf(env,customer,row.expires)});
 if(path==='status'){
  if(!prepared)return json({state:'not_found',safeToRetry:true,message:'La solicitud no llegó. Revisá la selección y volvé a enviarla con el mismo identificador.'});
  return ready(prepared);
 }
 if(path==='prepare'){
  const lines=Array.isArray(body.lines)?body.lines.map(l=>({id:l.id,qty:l.quantity})):null;
  const payload={lines,method:body.contact?.paymentMethod==='Efectivo en dólar'?'Efectivo en dólares':body.contact?.paymentMethod,personalization:body.contact?.personalization||'No',message:body.contact?.notes||'',contact:body.contact||{}};
  const fingerprint=await hash(payload);
  if(prepared&&prepared.payload_hash!==fingerprint)throw new InputError('El identificador pertenece a otra selección.',409);
  const response=await invoke('/estimate',{lines});const estimate=await response.json();
  const expires=Date.now()+10*60000;
  await env.DB.prepare('INSERT INTO management_preparations(id,customer,payload_hash,payload,quote,observed,expires) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET quote=excluded.quote,observed=excluded.observed,expires=excluded.expires WHERE management_preparations.customer=excluded.customer AND management_preparations.payload_hash=excluded.payload_hash')
   .bind(id,customer,fingerprint,JSON.stringify(payload),JSON.stringify(estimate.quote),estimate.observed,expires).run();
  prepared=await env.DB.prepare('SELECT * FROM management_preparations WHERE id=?').bind(id).first();
  // Always review server-calculated totals when moving into the external flow.
  return ready(prepared);
 }
 if(!prepared)throw new InputError('Primero revisá los productos y el presupuesto.',409);
 if(Date.now()>prepared.expires){
  const payload=JSON.parse(prepared.payload),response=await invoke('/estimate',{lines:payload.lines}),estimate=await response.json();
  await env.DB.prepare('UPDATE management_preparations SET quote=?,observed=?,expires=? WHERE id=? AND customer=?').bind(JSON.stringify(estimate.quote),estimate.observed,Date.now()+10*60000,id,customer).run();
  return ready(await env.DB.prepare('SELECT * FROM management_preparations WHERE id=?').bind(id).first());
 }
 if(body.token!==await managementCsrf(env,customer,prepared.expires))throw new InputError('Actualizá la revisión antes de enviar.',403);
 const payload=JSON.parse(prepared.payload);
 const response=await invoke('/create',{requestId:id,lines:payload.lines,method:payload.method,personalization:payload.personalization,message:payload.message,observed:prepared.observed,stockAccepted:body.stockAccepted===true},payload.contact);
 const result=await response.json();
 if(['changed','stock'].includes(result.state)){
  await env.DB.prepare('UPDATE management_preparations SET quote=?,observed=? WHERE id=? AND customer=?').bind(JSON.stringify(result.quote),result.observed,id,customer).run();
  return ready(await env.DB.prepare('SELECT * FROM management_preparations WHERE id=?').bind(id).first());
 }
 if(result.state!=='created')throw new InputError('No pudimos verificar la solicitud. Conservá el identificador.',503);
 await env.DB.prepare('DELETE FROM management_preparations WHERE id=? AND customer=?').bind(id,customer).run();
 return json({state:'confirmed',requestId:id,name:`CBX-${result.record.number}`,reference:result.record.id,artifactId:`comprabox:operation:${result.record.id}`,kind:'external'});
}
