import { InputError, paymentDeadline, cents } from './quote-domain.mjs';

export const TERMS = [['HOURS_24','24 horas corridas'],['RECEIPT','Al recibir el presupuesto'],['FULFILLMENT','Al entregar'],['NET_7','7 días'],['NET_15','15 días'],['NET_30','30 días'],['FIXED','Fecha fija']];
export const METHODS = ['Efectivo en pesos','Efectivo en dólares','Transferencia en pesos','Transferencia en USDT'];
export const STAGES = ['Sin iniciar','En preparación','Listo para entregar','Entregado'];
export const total = r => r.lines.reduce((sum,l) => safe(sum + l.unit*l.qty), 0);
export const paid = r => r.payments.reduce((sum,p) => safe(sum+p.usd),0);
export const balance = r => Math.max(0,(r.snapshot?.usd ?? total(r))-paid(r));
export const expired = (r,now=Date.now()) => !!r.snapshot?.due && Date.parse(r.snapshot.due)<=now && paid(r)===0 && !['cancelled','closed'].includes(r.commercial);
export function status(r,now=Date.now()) {
  if(r.commercial==='cancelled') return 'Cancelada';
  if(r.commercial==='closed') return 'Finalizada';
  if(expired(r,now)) return 'Vencida';
  if(r.commercial==='agreed') return 'Confirmada';
  return r.snapshot?'Vigente':'Por revisar';
}
export function safe(value) { if(!Number.isSafeInteger(value)||value<0) throw new InputError('El importe supera el límite permitido.'); return value; }
export function clean(value,max=1000) {
  if(typeof value!=='string'||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw new InputError('Revisá los datos ingresados.');
  return value.trim();
}
export function quantity(value) { if(!Number.isSafeInteger(value)||value<1||value>1000000) throw new InputError('Ingresá cantidades enteras entre 1 y 1.000.000.'); return value; }
export function unitPrice(product,q) {
  if(!product.pricingReady) throw new InputError(`Completá los datos de caja y recargos de ${product.name}.`);
  return safe(product.base+(q>=product.box?0:q>=Math.ceil(product.box/2)?product.half:product.quarter));
}
export function estimate(products,selection,rate) {
  if(!Array.isArray(selection)||!selection.length||selection.length>100) throw new InputError('Elegí entre 1 y 100 variantes.');
  if(!Number.isFinite(rate)||rate<=0) throw new InputError('No hay una cotización vigente del dólar.',503);
  const quantities=new Map();
  for(const l of selection) {
    if(typeof l?.id!=='string'||!/^\d{1,20}$/.test(l.id)) throw new InputError('Variante inválida.');
    quantities.set(l.id,quantity((quantities.get(l.id)||0)+quantity(l.qty)));
  }
  const grouped=new Map();
  for(const [id,q] of quantities) {
    const p=products.find(p=>p.id===id); if(!p) throw new InputError('Un producto ya no está disponible en el catálogo.');
    grouped.set(p.productId,(grouped.get(p.productId)||0)+q);
  }
  if([...grouped.values()].some(q=>q<3)) throw new InputError('La compra mínima es de 3 unidades por producto.');
  const lines=[...quantities].map(([id,qty])=>{
    const p=products.find(p=>p.id===id);
    return {id,productId:p.productId,title:p.name,variant:p.variant,sku:p.sku,image:p.image,qty,unit:unitPrice(p,grouped.get(p.productId)),stock:p.stock};
  });
  const usd=total({lines}),ars=lines.reduce((sum,l)=>safe(sum+Math.round(l.unit*rate)*l.qty),0);
  return {lines,usd,ars,rate,noStock:lines.some(l=>l.stock===0)};
}
function history(r,text,actor,now,internal=false) { r.history.push({date:new Date(now).toISOString(),text,actor,internal}); }
export function newOperation({id,customer,contact,quote,method,personalization,message='',source=null},actor,now=Date.now()) {
  if(!METHODS.includes(method)) throw new InputError('Elegí el medio de pago preferido.');
  if(!['Sí','No','Necesito asesoramiento'].includes(personalization)) throw new InputError('Indicá si necesitás personalización.');
  const r={id,customer,contact,created:new Date(now).toISOString(),method,personalization,message:clean(message,2000),source,
    lines:quote.lines,estimatedRate:quote.rate,snapshot:null,versions:[],commercial:'open',stage:'Sin iniciar',payments:[],notes:[],history:[],commands:[]};
  history(r,source?'Recotización solicitada.':'Solicitud recibida.',actor,now); return r;
}
export function applyCommand(record,body,actor,{now=Date.now(),rate,serverLines}={}) {
  const r=structuredClone(record),active=!['cancelled','closed'].includes(r.commercial);
  if(!active) throw new InputError('Esta operación está cerrada.',409);
  const action=body.action;
  if(action==='note') {
    r.notes.push({text:clean(body.text,2000),date:new Date(now).toISOString(),actor});
    if(!r.notes.at(-1).text) throw new InputError('Escribí una nota.');
    history(r,'Nota interna agregada.',actor,now,true);
  } else if(action==='edit') {
    if(r.snapshot) throw new InputError('Creá una nueva versión antes de modificar un presupuesto publicado.',409);
    if(serverLines)r.lines=serverLines;
    else { if(!Array.isArray(body.lines)||body.lines.length!==r.lines.length) throw new InputError('Revisá los productos.');
    r.lines=r.lines.map(l=>{
      const update=body.lines.find(x=>x.id===l.id); if(!update) throw new InputError('Revisá las variantes.');
      return {...l,qty:quantity(update.qty),unit:cents(update.price)};
    });
    }
    if(total(r)<=0) throw new InputError('El total debe ser mayor que cero.');
    history(r,'Productos, cantidades y precios revisados.',actor,now);
  } else if(action==='publish') {
    if(r.snapshot) throw new InputError('El presupuesto ya está publicado.',409);
    if(!Number.isFinite(rate)||rate<=0||total(r)<=0) throw new InputError('Revisá el total y el tipo de cambio.');
    if(!TERMS.some(([t])=>t===body.terms)) throw new InputError('Elegí una condición de vigencia.');
    // RECEIPT is immediate here, explicitly labelled as receipt of this budget.
    const due=paymentDeadline(body.terms,new Date(now).toISOString(),body.fixed);
    r.snapshot={usd:total(r),ars:safe(Math.round(total(r)*rate)),rate,issued:new Date(now).toISOString(),due,terms:body.terms,lines:structuredClone(r.lines),version:r.versions.length+1};
    r.versions.push(structuredClone(r.snapshot));
    history(r,'Presupuesto publicado. Comienza su vigencia.',actor,now);
  } else if(action==='revision') {
    if(!r.snapshot||paid(r)>0||r.commercial==='agreed') throw new InputError('No se puede revisar una operación confirmada o con pagos.',409);
    r.snapshot=null; r.acceptedAt=null; history(r,'Nueva versión en revisión; el presupuesto anterior se conserva.',actor,now);
  } else if(action==='confirm'||action==='accept') {
    if(!r.snapshot||expired(r,now)) throw new InputError('Se necesita un presupuesto publicado y vigente.',409);
    if(r.commercial!=='agreed') { r.commercial='agreed';r.acceptedAt=new Date(now).toISOString();history(r,'Cotización confirmada comercialmente, sin registrar un pago.',actor,now); }
  } else if(action==='payment') {
    if(!r.snapshot) throw new InputError('Publicá el presupuesto antes de registrar pagos.');
    const value=cents(body.amount),currency=body.currency,method=body.method;
    if(!METHODS.includes(method)||!['ARS','USD','USDT'].includes(currency)||!value) throw new InputError('Revisá el importe y el medio de pago.');
    const expected=method===METHODS[0]||method===METHODS[2]?'ARS':method===METHODS[1]?'USD':'USDT';
    if(expected!==currency) throw new InputError('El medio de pago y la moneda no coinciden.');
    const paymentRate=currency==='ARS'?r.snapshot.rate:1,usd=Math.round(value/paymentRate);
    const when=Date.parse(body.date);
    if(!Number.isFinite(when)||when>now+60000||when<Date.parse(r.created)) throw new InputError('Revisá la fecha del pago.');
    if(usd<=0||usd>balance(r)) throw new InputError('El pago supera el saldo o es demasiado pequeño.');
    r.payments.push({id:body.commandId,amount:value,currency,rate:paymentRate,usd,method,date:new Date(when).toISOString(),reference:clean(body.reference||'',200),note:clean(body.note||'',1000),actor});
    history(r,'Pago externo registrado.',actor,now);
  } else if(action==='stage') {
    if(r.commercial!=='agreed'||!STAGES.includes(body.stage)) throw new InputError('Confirmá comercialmente antes de actualizar la preparación.');
    r.stage=body.stage;
    if(body.stage==='Entregado'&&r.snapshot?.terms==='FULFILLMENT'&&!r.snapshot.due) r.snapshot.due=new Date(now).toISOString();
    history(r,`Preparación actualizada: ${body.stage}.`,actor,now);
  } else if(action==='cancel') {
    if(paid(r)>0) throw new InputError('La operación tiene pagos. Requiere conciliación antes de cancelar.',409);
    const reason=clean(body.reason,1000); if(!reason) throw new InputError('Indicá el motivo.');
    r.commercial='cancelled'; history(r,`Operación cancelada. ${reason}`,actor,now);
  } else if(action==='finish') {
    r.commercial='closed'; history(r,'Seguimiento finalizado. Se conservan saldo y entrega.',actor,now);
  } else throw new InputError('Acción inválida.');
  return r;
}
export function customerView(r) {
  return {id:r.id,number:r.number,version:r.version,created:r.created,source:r.source,method:r.method,personalization:r.personalization,message:r.message,
    lines:r.snapshot?.lines||r.lines,snapshot:r.snapshot,commercial:r.commercial,stage:r.stage,acceptedAt:r.acceptedAt,status:status(r),paid:paid(r),balance:balance(r),canRequote:expired(r),
    history:r.history.filter(e=>!e.internal).map(({text,date})=>({text,date})),
    payments:r.payments.map(({amount,currency,usd,method,date})=>({amount,currency,usd,method,date}))};
}
