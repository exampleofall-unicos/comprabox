import {InputError,json,uuid,hash} from './quote-domain.mjs';
import {clean,balance,paid} from './management-domain.mjs';
import {accountSummary,accountEligible,creditEligible,createReceipt,applyReceipt,receiptView,validateMoney,distribute} from './management-ledger.mjs';

const one=(db,sql,...v)=>db.prepare(sql).bind(...v).first();
const all=async(db,sql,...v)=>(await db.prepare(sql).bind(...v).all()).results;
const hydrate=r=>({...JSON.parse(r.document),number:r.number,version:r.version});
const customerId=v=>{if(!/^[1-9]\d{0,19}$/.test(v||''))throw new InputError('Elegí un cliente.');return v;};
export const accountVersion=async(env,customer)=>(await one(env.DB,'SELECT version FROM management_accounts WHERE customer=?',customer))?.version??0;
export async function accountLock(env,customer,version){
  await env.DB.prepare('INSERT OR IGNORE INTO management_accounts(customer) VALUES(?)').bind(customer).run();
  return env.DB.prepare('UPDATE management_accounts SET version=CASE WHEN version=? THEN version+1 ELSE NULL END WHERE customer=?').bind(version,customer);
}
export function operationWrite(env,r){return env.DB.prepare('UPDATE management_operations SET document=?,version=CASE WHEN version=? THEN version+1 ELSE NULL END,updated=? WHERE id=?').bind(JSON.stringify(r),r.version,Date.now(),r.id);}
export function operationWrites(env,records){
  const updates=JSON.stringify(records.map(r=>({id:r.id,version:r.version,document:JSON.stringify(r)})));
  return env.DB.prepare(`UPDATE management_operations SET document=(SELECT json_extract(value,'$.document') FROM json_each(?) WHERE json_extract(value,'$.id')=management_operations.id),version=CASE WHEN version=(SELECT json_extract(value,'$.version') FROM json_each(?) WHERE json_extract(value,'$.id')=management_operations.id) THEN version+1 ELSE NULL END,updated=? WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?))`).bind(updates,updates,Date.now(),updates);
}
export async function atomic(env,statements){
  try{await env.DB.batch(statements);}catch(e){if(/NOT NULL|constraint|CHECK/i.test(e.message))throw new InputError('La cuenta o el pedido cambió. Actualizá antes de continuar.',409);throw e;}
}
async function load(env,customer){
  const rows=await all(env.DB,'SELECT * FROM management_operations WHERE customer=? ORDER BY number',customer);
  const receipts=(await all(env.DB,'SELECT document FROM management_receipts WHERE customer=? ORDER BY created DESC',customer)).map(r=>JSON.parse(r.document));
  return {records:rows.map(hydrate),receipts,version:await accountVersion(env,customer)};
}
const reportView=(r,admin)=>{
  const p=JSON.parse(r.document),v={id:r.id,customer:r.customer,version:r.version,status:r.status,amount:p.amount,currency:p.currency,method:p.method,date:p.date,order:p.order,orders:p.orders,message:p.message,attachment:p.attachment,created:p.created,resolvedAt:p.resolvedAt,receiptId:p.receiptId,rejection:p.rejection};
  v.credit=!!p.credit;return admin?{...v,reference:p.reference}:v;
};
export async function ledgerState(env,customer,rate,admin=false){
  const data=await load(env,customer),summary=accountSummary(data.records,data.receipts,rate);
  const reports=await all(env.DB,'SELECT * FROM management_payment_reports WHERE customer=? ORDER BY created DESC LIMIT 100',customer);
  if(!admin)summary.legacy=summary.legacy.map(({amount,currency,usd,method,date,order,number})=>({amount,currency,usd,method,date,order,number}));
  return {...summary,version:data.version,receipts:data.receipts.map(p=>receiptView(p,admin)),reports:reports.map(r=>reportView(r,admin))};
}
async function actionAlready(env,id,customer,fingerprint){
  const old=await one(env.DB,'SELECT * FROM management_account_actions WHERE id=?',id);
  if(!old)return false;
  if(old.customer!==customer||old.hash!==fingerprint)throw new InputError('El identificador corresponde a otra acción.',409);
  return true;
}
function actionWrite(env,id,customer,fingerprint,document){return env.DB.prepare('INSERT INTO management_account_actions(id,customer,hash,document,created) VALUES(?,?,?,?,?)').bind(id,customer,fingerprint,JSON.stringify(document),Date.now());}
function receiptWrite(env,p,update=false){return env.DB.prepare(update?'UPDATE management_receipts SET document=? WHERE id=? AND customer=?':'INSERT INTO management_receipts(document,id,customer,created) VALUES(?,?,?,?)').bind(...(update?[JSON.stringify(p),p.id,p.customer]:[JSON.stringify(p),p.id,p.customer,Date.now()]));}
async function fileInfo(file){
  if(!file)return null;
  const name=clean(file.name||'',120).replace(/[\\/]/g,'_'),data=file.data;
  if(!name||typeof data!=='string'||data.length>1398104||!/^[A-Za-z0-9+/]*={0,2}$/.test(data))throw new InputError('Adjuntá un PDF, PNG, JPEG o WebP de hasta 1 MB.');
  let raw;try{raw=atob(data);}catch{throw new InputError('Comprobante inválido.');}
  if(!raw.length||raw.length>1048576)throw new InputError('El comprobante debe pesar hasta 1 MB.');
  const b=i=>raw.charCodeAt(i),type=raw.startsWith('%PDF-')?'application/pdf':raw.slice(0,8)==='\x89PNG\r\n\x1a\n'?'image/png':b(0)===255&&b(1)===216&&b(2)===255?'image/jpeg':raw.startsWith('RIFF')&&raw.slice(8,12)==='WEBP'?'image/webp':null;
  if(!type)throw new InputError('Formato de comprobante no permitido. Usá PDF, PNG, JPEG o WebP.');
  return {name,type,data,size:raw.length};
}
export async function handleLedger({request,env,identity,path,body,rate,actor,customer:providedCustomer}){
  const admin=!!identity.admin,url=new URL(request.url);
  if(request.method==='GET'&&path==='/payment-reports'){
    if(!admin)throw new InputError('Acción no autorizada.',403);
    return json({reports:(await all(env.DB,'SELECT * FROM management_payment_reports ORDER BY created DESC LIMIT 100')).map(r=>reportView(r,true))});
  }
  if(request.method==='GET'&&path==='/payment-file'){
    const id=uuid(url.searchParams.get('id')),row=await one(env.DB,'SELECT * FROM management_payment_files WHERE id=?',id);
    if(!row||!admin&&row.customer!==identity.customer)throw new InputError('Comprobante no encontrado.',404);
    return json({name:row.name,type:row.type,data:row.data});
  }
  const customer=customerId(admin?(providedCustomer||body?.customer||url.searchParams.get('customer')):identity.customer);
  if(request.method==='GET'&&path==='/account')return json({account:await ledgerState(env,customer,rate,admin)});
  if(request.method!=='POST')return null;
  const id=uuid(body.commandId),fingerprint=await hash({...body,csrf:undefined});
  if(path==='/payment-report'){
    if(admin)throw new InputError('Informar un pago corresponde al cliente.',403);
    const existing=await one(env.DB,'SELECT * FROM management_payment_reports WHERE id=?',id);
    if(existing){const old=JSON.parse(existing.document);if(existing.customer!==customer||old.hash!==fingerprint)throw new InputError('El identificador corresponde a otro aviso.',409);return json({report:reportView(existing,false),duplicate:true});}
    const count=await one(env.DB,"SELECT COUNT(*) AS n FROM management_payment_reports WHERE customer=? AND status='pending'",customer);
    if(count.n>=20)throw new InputError('Tenés pagos pendientes de revisión. Esperá la confirmación de Comprabox.',429);
    const data=await load(env,customer);
    let money;
    if(body.credit===true){
      if(!Array.isArray(body.orders)||!body.orders.length)throw new InputError('Elegí pedidos para aplicar el saldo a favor.');
      const available=data.receipts.filter(p=>!p.reversedAt).reduce((n,p)=>n+p.remaining,0);
      if(!available)throw new InputError('No hay saldo a favor disponible.');
      money={amount:available,currency:'USD',method:'Saldo a favor',date:new Date().toISOString()};
    }else money=validateMoney(body);
    if(body.order&&!data.records.some(r=>r.id===body.order&&r.snapshot&&r.commercial!=='cancelled'))throw new InputError('Pedido no encontrado.',404);
    if(body.orders&&(!Array.isArray(body.orders)||body.orders.length>500||body.orders.some(id=>!data.records.some(r=>r.id===id&&(body.credit?creditEligible(r):accountEligible(r))&&balance(r)>0))))throw new InputError('Revisá los pedidos seleccionados.');
    const file=await fileInfo(body.file),document={...money,credit:body.credit===true,order:body.order||null,orders:body.orders,message:clean(body.message||'',1000),reference:clean(body.reference||'',200),created:new Date().toISOString(),hash:fingerprint,attachment:file?{name:file.name,type:file.type,size:file.size}:null};
    const statements=[env.DB.prepare('INSERT INTO management_payment_reports(id,customer,document,created) VALUES(?,?,?,?)').bind(id,customer,JSON.stringify(document),Date.now())];
    if(file)statements.push(env.DB.prepare('INSERT INTO management_payment_files(id,customer,name,type,data,size) VALUES(?,?,?,?,?,?)').bind(id,customer,file.name,file.type,file.data,file.size));
    await atomic(env,statements);return json({report:reportView(await one(env.DB,'SELECT * FROM management_payment_reports WHERE id=?',id),false)},201);
  }
  if(!admin)throw new InputError('Solo Comprabox puede acreditar o corregir pagos.',403);
  if(await actionAlready(env,id,customer,fingerprint))return json({account:await ledgerState(env,customer,rate,true),duplicate:true});
  const data=await load(env,customer);
  if(body.accountVersion!==undefined&&body.accountVersion!==data.version)throw new InputError('La cuenta cambió. Actualizá antes de continuar.',409);
  let report=null;
  if(body.report){
    report=await one(env.DB,'SELECT * FROM management_payment_reports WHERE id=? AND customer=?',uuid(body.report),customer);
    if(!report||report.status!=='pending'||body.reportVersion!==report.version)throw new InputError('El aviso de pago ya cambió o fue revisado.',409);
  }
  if(report&&JSON.parse(report.document).credit&&path==='/account-payment'){path='/apply-credit';body={...body,orders:JSON.parse(report.document).orders};}
  const changed=new Map(),statements=[await accountLock(env,customer,data.version)];let receipt;
  if(path==='/account-payment'){
    const input=report?{...body,...JSON.parse(report.document),customer,commandId:id,inValidity:body.inValidity,reason:body.reason}: {...body,customer};
    // Approval never accepts the customer's claimed conversion or approval state.
    if(report){input.amount=(JSON.parse(report.document).amount/100).toFixed(2);input.order=JSON.parse(report.document).order;input.orders=JSON.parse(report.document).orders;}
    receipt=createReceipt(input,data.records,rate,{actor,policy:'equal'});
    if(body.orderVersion!==undefined&&data.records.find(r=>r.id===input.order)?.version!==body.orderVersion)throw new InputError('El pedido cambió. Actualizá antes de continuar.',409);
    if(report)receipt.report=report.id;
    for(const r of applyReceipt(data.records,receipt,actor))changed.set(r.id,r);
    statements.push(receiptWrite(env,receipt));
  }else if(path==='/apply-credit'){
    if(!Array.isArray(body.orders)||!body.orders.length)throw new InputError('Elegí los pedidos para aplicar el saldo a favor.');
    const targets=data.records.filter(r=>body.orders.includes(r.id)&&creditEligible(r)&&balance(r)>0);
    if(targets.length!==body.orders.length)throw new InputError('Un pedido ya no tiene saldo.',409);
    let remaining=Math.min(targets.reduce((n,r)=>n+balance(r),0),report?JSON.parse(report.document).amount:Number.MAX_SAFE_INTEGER),updated=new Map(targets.map(r=>[r.id,r]));
    for(const credit of data.receipts.filter(p=>!p.reversedAt&&p.remaining>0).reverse()){
      if(!remaining)break;
      const allocations=distribute(Math.min(credit.remaining,remaining),[...updated.values()],'equal'),used=allocations.reduce((n,a)=>n+a.usd,0);
      allocations.forEach(a=>{a.number=updated.get(a.id).number;});
      const application={...credit,allocations};for(const r of applyReceipt([...updated.values()],application,actor,Date.now(),id))updated.set(r.id,r);
      credit.allocations.push(...allocations.map(a=>({...a,application:id})));credit.remaining-=used;remaining-=used;statements.push(receiptWrite(env,credit,true));
    }
    if(!statements.some(s=>s!==statements[0]))throw new InputError('No hay saldo a favor disponible.');
    for(const r of updated.values())changed.set(r.id,r);
  }else if(path==='/reverse-payment'){
    const p=data.receipts.find(p=>p.id===body.receipt);
    if(!p||p.reversedAt)throw new InputError('El pago ya fue revertido o no existe.',409);
    const reason=clean(body.reason||'',1000);if(!reason)throw new InputError('Indicá el motivo de la reversión.');
    p.reversedAt=new Date().toISOString();p.reversedBy=actor;p.reversalReason=reason;
    for(const original of data.records.filter(r=>r.payments.some(x=>x.receiptId===p.id&&!x.reversedAt))){
      const r=structuredClone(original);for(const payment of r.payments)if(payment.receiptId===p.id)payment.reversedAt=p.reversedAt;
      r.history.push({text:'Pago revertido. El saldo fue actualizado.',date:p.reversedAt,actor,internal:false});changed.set(r.id,r);
    }
    statements.push(receiptWrite(env,p,true));
  }else if(path==='/reject-payment'){
    if(!report)throw new InputError('Elegí un pago informado.');
    if(!clean(body.reason||'',1000))throw new InputError('Indicá el motivo del rechazo.');
  }else return null;
  if(report){
    const doc={...JSON.parse(report.document),resolvedAt:new Date().toISOString(),receiptId:receipt?.id||null,creditApplied:path==='/apply-credit',rejection:path==='/reject-payment'?clean(body.reason,1000):null};
    statements.push(env.DB.prepare('UPDATE management_payment_reports SET document=?,status=?,version=CASE WHEN version=? AND status=\'pending\' THEN version+1 ELSE NULL END WHERE id=?').bind(JSON.stringify(doc),path==='/reject-payment'?'rejected':'approved',report.version,report.id));
  }
  if(changed.size)statements.push(operationWrites(env,[...changed.values()]));
  statements.push(actionWrite(env,id,customer,fingerprint,{path,receipt:receipt?.id,report:report?.id,actor}));
  await atomic(env,statements);
  return json({account:await ledgerState(env,customer,rate,true),...(receipt?{receipt}:{} )});
}
