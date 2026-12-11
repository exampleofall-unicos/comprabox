import {InputError,cents} from './quote-domain.mjs';
import {paid,balance,total,safe,clean,METHODS} from './management-domain.mjs';

export const accountEligible=r=>!!r.snapshot&&r.commercial!=='cancelled'&&(paid(r)>0||r.stage==='Entregado'||!!r.deliveredAt);
export const creditEligible=(r,now=Date.now())=>accountEligible(r)||!!r.snapshot&&r.commercial==='agreed'&&(!r.snapshot.due||Date.parse(r.snapshot.due)>now);
export const paymentState=r=>!r.snapshot?'Sin presupuesto':balance(r)===0?'Pagado':paid(r)>0?'Pago parcial':'Pendiente';
export function accountSummary(records,receipts,rate){
  const orders=records.filter(accountEligible).filter(r=>balance(r)>0).map(r=>({id:r.id,number:r.number,created:r.created,total:r.snapshot.usd,paid:paid(r),balance:balance(r),stage:r.stage,commercial:r.commercial,paymentState:paymentState(r)}));
  const debt=orders.reduce((n,r)=>safe(n+r.balance),0),credit=receipts.filter(p=>!p.reversedAt).reduce((n,p)=>safe(n+p.remaining),0);
  const legacy=records.flatMap(r=>r.payments.filter(p=>!p.receiptId&&!p.reversedAt).map(p=>({...p,order:r.id,number:r.number})));
  const active=receipts.filter(p=>!p.reversedAt),paymentsUsd=[...active,...legacy].reduce((n,p)=>safe(n+p.usd),0);
  const creditOrders=records.filter(r=>!accountEligible(r)&&creditEligible(r)&&balance(r)>0).map(r=>({id:r.id,number:r.number,balance:balance(r)}));
  return {debt,credit,creditOrders,net:debt-credit,ars:rate?.value?Math.round((debt-credit)*rate.value):null,orders,paymentsUsd,paymentsCount:active.length+legacy.length,legacy};
}
export function validateMoney(body,now=Date.now()){
  if(!/^\d+(?:\.\d{1,2})?$/.test(String(body.amount)))throw new InputError('Ingresá un importe con hasta dos decimales.');
  const amount=cents(body.amount),currency=body.currency,method=body.method,date=Date.parse(body.date);
  if(!amount||!['ARS','USD','USDT'].includes(currency)||!METHODS.includes(method))throw new InputError('Revisá importe, moneda y medio de pago.');
  const expected=method.includes('pesos')?'ARS':method.includes('USDT')?'USDT':'USD';
  if(expected!==currency)throw new InputError('El medio y la moneda no coinciden.');
  if(!Number.isFinite(date)||date>now+60000)throw new InputError('Revisá la fecha del pago.');
  return {amount,currency,method,date:new Date(date).toISOString()};
}
export function distribute(amount,records,policy){
  if(!['proportional','equal'].includes(policy))throw new InputError('Falta definir la distribución del pago.',409);
  const eligible=records.filter(r=>balance(r)>0),sum=eligible.reduce((n,r)=>safe(n+balance(r)),0),budget=Math.min(amount,sum);
  const allocations=new Map(eligible.map(r=>[r.id,0]));let remaining=budget;
  while(remaining>0){
    const open=eligible.filter(r=>allocations.get(r.id)<balance(r));
    if(!open.length)break;
    const weight=policy==='equal'?open.length:open.reduce((n,r)=>n+balance(r)-allocations.get(r.id),0);
    const parts=open.map(r=>{
      const room=balance(r)-allocations.get(r.id),numerator=BigInt(remaining)*BigInt(policy==='equal'?1:room),denominator=BigInt(weight);
      return {r,room,share:Math.min(room,Number(numerator/denominator)),fraction:numerator%denominator};
    });
    let used=0;for(const p of parts){allocations.set(p.r.id,allocations.get(p.r.id)+p.share);used+=p.share;}
    remaining-=used;
    // Distribute indivisible cents deterministically, never forgive a balance.
    parts.sort((a,b)=>a.fraction===b.fraction?a.r.number-b.r.number:a.fraction>b.fraction?-1:1);
    for(const p of parts){if(!remaining)break;if(allocations.get(p.r.id)<balance(p.r)){allocations.set(p.r.id,allocations.get(p.r.id)+1);remaining--;}}
  }
  return [...allocations].filter(([,usd])=>usd>0).map(([id,usd])=>({id,usd}));
}
export function createReceipt(body,records,rate,{now=Date.now(),actor,policy}={}){
  const money=validateMoney(body,now),scope=body.order?'order':'account';
  let targets;
  if(body.order){
    const r=records.find(r=>r.id===body.order);
    if(!r?.snapshot||r.commercial==='cancelled')throw new InputError('Elegí un pedido con presupuesto.',409);
    const within=!r.snapshot.due||now<Date.parse(r.snapshot.due),override=body.inValidity===true||body.inValidity==='on';
    if(!within&&!override)throw new InputError('La vigencia terminó. Registrá el pago en el estado de cuenta.',409);
    if(Date.parse(money.date)<Date.parse(r.snapshot.issued))throw new InputError('El pago no puede ser anterior al presupuesto.');
    if(override&&r.snapshot.due&&Date.parse(money.date)>=Date.parse(r.snapshot.due))throw new InputError('La fecha declarada debe estar dentro de la vigencia del presupuesto.');
    if(override&&!clean(body.reason||'',500))throw new InputError('Indicá el motivo de la acreditación en vigencia.');
    if(r.stage==='Entregado'&&!override)throw new InputError('El pedido está entregado. Usá el estado de cuenta.',409);
    rate={value:r.snapshot.rate,source:'Dólar del presupuesto',capturedAt:r.snapshot.issued};targets=[r];
  }else{
    targets=records.filter(accountEligible);
    if(body.orders!==undefined){
      if(!Array.isArray(body.orders)||body.orders.length>500||new Set(body.orders).size!==body.orders.length)throw new InputError('Revisá los pedidos seleccionados.');
      if(body.orders.some(id=>!targets.some(r=>r.id===id&&balance(r)>0)))throw new InputError('Un pedido seleccionado ya no tiene saldo en esta cuenta.',409);
      targets=targets.filter(r=>body.orders.includes(r.id));
    }
  }
  if(money.currency==='ARS'&&(!rate?.available&&scope==='account'||!Number.isFinite(rate?.value)||rate.value<=0))throw new InputError('No hay una tasa válida para acreditar este pago. Conservá el comprobante.',503);
  const paymentRate=money.currency==='ARS'?rate.value:1,usd=safe(Math.round(money.amount/paymentRate));
  if(!usd)throw new InputError('El pago es demasiado pequeño para acreditar un centavo USD.');
  const allocations=distribute(usd,targets,scope==='order'?'equal':policy);
  allocations.forEach(a=>{a.number=records.find(r=>r.id===a.id).number;});
  return {...money,id:body.commandId,customer:body.customer,scope,order:body.order||null,usd,rate:paymentRate,rateSource:money.currency==='ARS'?rate.source:'Equivalencia 1:1',rateCapturedAt:rate?.capturedAt||null,allocations,remaining:usd-allocations.reduce((n,a)=>n+a.usd,0),reference:clean(body.reference||'',200),note:clean(body.note||'',1000),inValidity:body.inValidity===true||body.inValidity==='on',reason:clean(body.reason||'',500),actor,created:new Date(now).toISOString()};
}
export function applyReceipt(records,receipt,actor,now=Date.now(),application=receipt.id){
  return receipt.allocations.map(a=>{
    const r=structuredClone(records.find(r=>r.id===a.id));if(!r||a.usd>balance(r))throw new InputError('El saldo cambió. Actualizá la cuenta.',409);
    r.payments.push({id:application+':'+r.id,receiptId:receipt.id,usd:a.usd,amount:Math.round(a.usd*receipt.rate),currency:receipt.currency,rate:receipt.rate,method:receipt.method,date:receipt.date,reference:receipt.reference,note:receipt.note,actor});
    r.history.push({text:'Pago aplicado al pedido.',date:new Date(now).toISOString(),actor,internal:false});return r;
  });
}
export function receiptView(p,admin){return admin?p:{id:p.id,date:p.date,created:p.created,amount:p.amount,currency:p.currency,method:p.method,usd:p.usd,rate:p.rate,rateSource:p.rateSource,allocations:p.allocations,remaining:p.remaining,reversedAt:p.reversedAt};}
